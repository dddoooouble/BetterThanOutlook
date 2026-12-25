// System SQLite. Each connection stays on one blocking worker.
use super::*;
use std::{ffi::c_void as Ptr, path::Path, ptr::null_mut};
#[link(name = "sqlite3")]
extern "C" {
    fn sqlite3_open(name: *const c_char, db: *mut *mut Ptr) -> i32;
    fn sqlite3_close(db: *mut Ptr) -> i32;
    fn sqlite3_busy_timeout(db: *mut Ptr, ms: i32) -> i32;
    fn sqlite3_prepare_v2(
        db: *mut Ptr,
        s: *const c_char,
        n: i32,
        q: *mut *mut Ptr,
        tail: *mut *const c_char,
    ) -> i32;
    fn sqlite3_bind_text(
        q: *mut Ptr,
        i: i32,
        v: *const c_char,
        n: i32,
        d: Option<unsafe extern "C" fn(*mut Ptr)>,
    ) -> i32;
    fn sqlite3_step(q: *mut Ptr) -> i32;
    fn sqlite3_column_text(q: *mut Ptr, i: i32) -> *const c_char;
    fn sqlite3_finalize(q: *mut Ptr) -> i32;
    fn sqlite3_errmsg(db: *mut Ptr) -> *const c_char;
}
pub struct Db(*mut Ptr);
impl Drop for Db {
    fn drop(&mut self) {
        unsafe {
            sqlite3_close(self.0);
        }
    }
}
struct Statement(*mut Ptr);
impl Drop for Statement {
    fn drop(&mut self) {
        unsafe {
            sqlite3_finalize(self.0);
        }
    }
}
impl Db {
    pub fn open(path: &Path) -> Result<Self, String> {
        let name = CString::new(path.as_os_str().as_encoded_bytes()).map_err(|e| e.to_string())?;
        let mut db = Self(null_mut());
        unsafe {
            if sqlite3_open(name.as_ptr(), &mut db.0) != 0 {
                return Err("無法開啟本機信箱".into());
            }
            sqlite3_busy_timeout(db.0, 2000);
        }
        for sql in [
 "CREATE TABLE IF NOT EXISTS directory(id TEXT PRIMARY KEY,info TEXT)",
 "CREATE TABLE IF NOT EXISTS mailbox(a TEXT,f TEXT,total INTEGER,checked INTEGER,PRIMARY KEY(a,f))",
 "CREATE TABLE IF NOT EXISTS summary(a TEXT,f TEXT,id TEXT,pos INTEGER,msg TEXT,PRIMARY KEY(a,f,id))",
 "CREATE INDEX IF NOT EXISTS by_position ON summary(a,f,pos)"
 ]{db.run(sql,&[])?;}
        Ok(db)
    }
    fn run(&self, sql: &str, args: &[&str]) -> Reply {
        let sql = CString::new(sql).unwrap();
        let mut rows = vec![];
        // SQLITE_STATIC bindings borrow args until Statement drops.
        unsafe {
            let error = || {
                CStr::from_ptr(sqlite3_errmsg(self.0))
                    .to_string_lossy()
                    .into_owned()
            };
            let mut q = Statement(null_mut());
            if sqlite3_prepare_v2(self.0, sql.as_ptr(), -1, &mut q.0, null_mut()) != 0 {
                return Err(error());
            }
            for (i, v) in args.iter().enumerate() {
                if sqlite3_bind_text(
                    q.0,
                    i as i32 + 1,
                    v.as_ptr().cast(),
                    v.len().try_into().map_err(|_| "資料過大")?,
                    None,
                ) != 0
                {
                    return Err(error());
                }
            }
            loop {
                match sqlite3_step(q.0) {
                    100 => {
                        let s = sqlite3_column_text(q.0, 0);
                        if s.is_null() {
                            return Err("空白快取".into());
                        }
                        rows.push(
                            serde_json::from_slice::<Value>(CStr::from_ptr(s).to_bytes())
                                .map_err(|e| e.to_string())?,
                        )
                    }
                    101 => return Ok(Value::Array(rows)),
                    _ => return Err(error()),
                }
            }
        }
    }
    pub fn apply(&self, p: &Value) -> Reply {
        let a = p["account"].as_str().unwrap_or("");
        let f = p["folder"].as_str().unwrap_or("");
        let op = p["op"].as_str().unwrap_or("");
        if op == "directory" {
            return self.run("SELECT info FROM directory ORDER BY rowid", &[]);
        }
        if op == "get" {
            self.run("BEGIN", &[])?;
            let meta = self.run(
                "SELECT json_object('count',total,'at',checked) FROM mailbox WHERE a=? AND f=?",
                &[a, f],
            )?;
            let rows = self.run(
                "SELECT msg FROM summary WHERE a=? AND f=? ORDER BY pos",
                &[a, f],
            )?;
            self.run("COMMIT", &[])?;
            return Ok(
                serde_json::json!({"rows":rows,"count":meta[0]["count"],"at":meta[0]["at"]}),
            );
        }
        self.run("BEGIN IMMEDIATE", &[])?;
        let result = (|| -> Reply {
            match op {
                "accounts" => {
                    let list = p["accounts"].to_string();
                    if !p["accounts"].is_array() {
                        return Err("帳號格式錯誤".into());
                    }
                    self.run("DELETE FROM directory WHERE id NOT IN (SELECT value->>'id' FROM json_each(?))",&[&list])?;
                    self.run("INSERT INTO directory SELECT value->>'id',value FROM json_each(?) WHERE true ON CONFLICT(id) DO UPDATE SET info=excluded.info WHERE info<>excluded.info",&[&list])?;
                    for t in ["summary", "mailbox"] {
                        self.run(&format!("DELETE FROM {t} WHERE a NOT IN (SELECT id FROM directory WHERE info->>'enabled'=1)"),&[])?;
                    }
                }
                "put" => {
                    let rows = p["rows"].as_array().ok_or("格式錯誤")?;
                    let count = p["count"].as_u64().ok_or("缺少數量")?;
                    if rows.len() > 40
                        || rows.len() as u64 > count
                        || rows.iter().any(|x| {
                            x["folder"] != f
                                || !x["id"]
                                    .as_str()
                                    .is_some_and(|id| id.starts_with(&format!("{a}|")))
                        })
                    {
                        return Err("信箱索引不符".into());
                    }
                    if self.run(
                        "SELECT 1 FROM directory WHERE id=? AND info->>'enabled'=1",
                        &[a],
                    )?[0]
                        != 1
                    {
                        return Err("帳號已停用".into());
                    }
                    let list = p["rows"].to_string();
                    self.run("DELETE FROM summary WHERE a=? AND f=? AND id NOT IN (SELECT value->>'id' FROM json_each(?))",&[a,f,&list])?;
                    self.run("INSERT INTO summary SELECT ?,?,value->>'id',key+1,value FROM json_each(?) WHERE true ON CONFLICT(a,f,id) DO UPDATE SET pos=excluded.pos,msg=excluded.msg WHERE pos<>excluded.pos OR msg<>excluded.msg",&[a,f,&list])?;
                    self.run(
                        "INSERT OR REPLACE INTO mailbox VALUES(?,?,?,?)",
                        &[a, f, &count.to_string(), &p["at"].to_string()],
                    )?;
                }
                _ => return Err("未知快取操作".into()),
            }
            Ok(Value::Null)
        })();
        self.run(if result.is_ok() { "COMMIT" } else { "ROLLBACK" }, &[])?;
        result
    }
}
#[tauri::command]
pub async fn local_cache(app: tauri::AppHandle, p: Value) -> Reply {
    use std::os::unix::fs::DirBuilderExt;
    use tauri::Manager;
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("MailCache");
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&path)
            .map_err(|e| e.to_string())?;
        Db::open(&path.join("index.sqlite3"))?.apply(&p)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[test]
fn restart_isolation_delta_and_query_time() {
    use serde_json::json;
    let path = std::env::temp_dir().join(format!(
        "neon-{}-{:?}.sqlite",
        std::process::id(),
        std::time::SystemTime::now()
    ));
    let open = || Db::open(&path).unwrap();
    let accounts =
        json!({"op":"accounts","accounts":[{"id":"A","enabled":true},{"id":"B","enabled":true}]});
    open().apply(&accounts).unwrap();
    let mut update =
        json!({"op":"put","account":"A","folder":"inbox","at":123,"count":8,"rows":[]});
    for a in ["A", "B"] {
        update["account"] = json!(a);
        update["rows"]=Value::Array((0..8).map(|i|json!({"id":format!("{a}|{i}"),"folder":"inbox","title":"主旨","source":"sender","done":false,"star":false,"start":123})).collect());
        open().apply(&update).unwrap();
        open().apply(&update).unwrap();
    }
    let get = json!({"op":"get","account":"A","folder":"inbox"});
    let mut samples = vec![];
    for _ in 0..100 {
        let start = std::time::Instant::now();
        let rows = open().apply(&get).unwrap();
        samples.push(start.elapsed().as_micros());
        assert_eq!(rows["rows"].as_array().unwrap().len(), 8);
        assert_eq!(rows["rows"][0]["id"], "A|0");
    }
    samples.sort();
    println!(
        "SQLite open+read+decode us p50={} p95={}",
        samples[49], samples[94]
    );
    update["rows"] = json!([{"id":"B|0","folder":"inbox","done":true}]);
    open().apply(&update).unwrap();
    let b = open()
        .apply(&json!({"op":"get","account":"B","folder":"inbox"}))
        .unwrap();
    assert_eq!(b["rows"].as_array().unwrap().len(), 1);
    assert_eq!(b["rows"][0]["done"], true);
    update["account"] = json!("A");
    assert!(open().apply(&update).is_err());
    assert_eq!(
        open().apply(&get).unwrap()["rows"]
            .as_array()
            .unwrap()
            .len(),
        8
    );
    std::fs::remove_file(path).unwrap()
}
