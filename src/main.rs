mod cache;
mod engine;
mod icon;
mod updates;
use serde_json::Value;
use std::{
    ffi::{c_char, CStr, CString},
    process::Command,
};
extern "C" {
    fn relay(raw: *const c_char) -> *mut c_char;
    fn free(ptr: *mut std::ffi::c_void);
}
type Reply = Result<Value, String>;
fn validate(p: &Value) -> Result<(), String> {
    let kind = p["kind"].as_str().unwrap_or_default();
    let op = p["op"].as_str().unwrap_or_default();
    let id = p["id"].as_str().is_some_and(|s| !s.is_empty());
    let start = p["start"].as_i64().unwrap_or_default();
    let end = p["end"].as_i64().unwrap_or_default();
    let dates = start > 0 && end > start && end - start <= 366 * 86400000;
    let valid = match (kind, op) {
        ("event", "list") => dates,
        ("task" | "mail", "list") => true,
        ("event" | "task", "save") => {
            start > 0
                && (kind == "task" || dates)
                && p["sourceId"].as_str().is_some_and(|s| !s.is_empty())
                && p["title"].as_str().is_some_and(|s| !s.trim().is_empty())
                && p["notes"].is_string()
                && (id || p.get("id").is_none())
        }
        ("task", "flags") => true,
        ("task", "flag") => {
            p["nativeId"].as_str().is_some_and(|s| !s.is_empty()) && p["value"].is_boolean()
        }
        ("task", "done") | ("mail", "read" | "star") => id && p["value"].is_boolean(),
        ("mail", "accounts" | "folders") => true,
        ("mail", "body" | "reply" | "open") => id,
        ("mail", "compose") => {
            p["subject"].is_string()
                && p["body"].is_string()
                && ["to", "cc"].iter().all(|k| {
                    p[*k].as_array().is_some_and(|a| {
                        a.iter().all(|v| {
                            v.as_str()
                                .is_some_and(|s| s.contains('@') && !s.contains(['\n', '\r']))
                        })
                    })
                })
        }
        _ => false,
    };
    if valid {
        Ok(())
    } else {
        Err("請確認標題與起訖時間".into())
    }
}
// Drain both pipes while waiting so a long body cannot block the subprocess.
fn read_mail(cmd: &mut Command) -> Result<std::process::Output, String> {
    use std::{
        io::Read,
        os::fd::AsRawFd,
        process::Stdio,
        time::{Duration, Instant},
    };
    let mut child = cmd
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut out = child.stdout.take().unwrap();
    let mut err = child.stderr.take().unwrap();
    let mut pipes = [out.as_raw_fd(), err.as_raw_fd()].map(|fd| libc::pollfd {
        fd,
        events: libc::POLLIN,
        revents: 0,
    });
    let start = Instant::now();
    let mut data = [vec![], vec![]];
    let result = (|| loop {
        if start.elapsed() > Duration::from_secs(30) {
            return Err("Apple 郵件讀取逾時，請確認自動化權限或按同步重試".to_owned());
        }
        if pipes.iter().all(|p| p.fd < 0) {
            if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
                let [stdout, stderr] = data;
                return Ok(std::process::Output {
                    status,
                    stdout,
                    stderr,
                });
            }
            std::thread::sleep(Duration::from_millis(2));
            continue;
        }
        if unsafe { libc::poll(pipes.as_mut_ptr(), 2, 250) } < 0 {
            let e = std::io::Error::last_os_error();
            if e.kind() == std::io::ErrorKind::Interrupted {
                continue;
            }
            return Err(e.to_string());
        }
        for (i, pipe) in pipes.iter_mut().enumerate() {
            if pipe.revents == 0 {
                continue;
            }
            let mut buf = [0; 8192];
            let n = if i == 0 {
                out.read(&mut buf)
            } else {
                err.read(&mut buf)
            }
            .map_err(|e| e.to_string())?;
            if n == 0 {
                pipe.fd = -1
            } else {
                data[i].extend_from_slice(&buf[..n])
            }
        }
    })();
    if result.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    result
}
fn inbox_batch(p: &Value) -> Reply {
    let account = p["account"].as_str().ok_or("未選擇帳號")?;
    let offset = p["offset"].as_u64().unwrap_or(0).min(39);
    let limit = p["limit"].as_u64().unwrap_or(40).clamp(1, 40 - offset);
    let mut cmd = Command::new("/usr/bin/osascript");
    let known = p["known"]
        .as_array()
        .map(|xs| {
            xs.iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join(",")
        })
        .unwrap_or_default();
    cmd.args([
        "-e",
        include_str!("inbox.applescript"),
        account,
        &offset.to_string(),
        &limit.to_string(),
        if p["force"] == true { "yes" } else { "no" },
        &known,
    ]);
    let out = read_mail(&mut cmd)?;
    if !out.status.success() {
        return Err("信箱無法批次讀取".into());
    }
    let parsing = std::time::Instant::now();
    let result: Value = serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())?;
    if !result["rows"].is_array() {
        return Err("信箱格式不符".into());
    }
    Ok(
        serde_json::json!({"accounts":[{"id":account,"count":result["total"]}],"rows":result["rows"],"warnings":[],"batch":true,"parseUs":parsing.elapsed().as_micros()}),
    )
}
fn sync(p: Value) -> Reply {
    validate(&p)?;
    if p["kind"] == "mail" && p["op"] == "body" && p["folder"] == "inbox" {
        if let (Some((account, mid)), Some(pos)) = (
            p["id"].as_str().and_then(|s| s.rsplit_once('|')),
            p["position"].as_u64(),
        ) {
            let mut command = Command::new("/usr/bin/osascript");
            command.args([
                "-e",
                include_str!("body.applescript"),
                account,
                &pos.to_string(),
                mid,
            ]);
            let output = read_mail(&mut command)?;
            if output.status.success() && !output.stdout.iter().all(u8::is_ascii_whitespace) {
                return Ok(Value::String(
                    String::from_utf8_lossy(&output.stdout).into_owned(),
                ));
            }
        }
    }
    if p["kind"] == "mail" && p["op"] == "list" && p["folder"] == "inbox" {
        if let Ok(batch) = inbox_batch(&p) {
            return Ok(batch);
        }
    }
    let raw = p.to_string();
    let mail = p["kind"] == "mail";
    let flags = p["op"] == "flags" || p["op"] == "flag";
    let data = if mail || flags {
        let out = if p["op"] == "compose" {
            use std::{io::Write, process::Stdio};
            let mut child = Command::new("/usr/bin/osascript")
                .args(["-l", "JavaScript", "-e", include_str!("compose.js")])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .map_err(|e| e.to_string())?;
            child
                .stdin
                .take()
                .ok_or("無法開啟草稿")?
                .write_all(raw.as_bytes())
                .map_err(|e| e.to_string())?;
            child.wait_with_output().map_err(|e| e.to_string())?
        } else {
            let mut cmd = Command::new("/usr/bin/osascript");
            cmd.args([
                "-l",
                "JavaScript",
                "-e",
                if flags {
                    include_str!("flags.js")
                } else {
                    include_str!("mail.js")
                },
                &raw,
            ]);
            if mail
                && matches!(
                    p["op"].as_str(),
                    Some("accounts" | "folders" | "list" | "body")
                )
            {
                read_mail(&mut cmd)?
            } else {
                cmd.output().map_err(|e| e.to_string())?
            }
        };
        if !out.status.success() {
            let error = String::from_utf8_lossy(&out.stderr);
            if error.contains("-1743") || error.contains("not authorized") {
                return Err(format!(
                    "請在系統設定 → 隱私權與安全性 → 自動化，允許 Neon Relay 控制{}",
                    if flags { "提醒事項" } else { "郵件" }
                ));
            }
            return Err(error.into_owned());
        }
        out.stdout
    } else {
        let input = CString::new(raw).map_err(|e| e.to_string())?;
        // EventKit returns a strdup-owned JSON buffer, consumed once here.
        unsafe {
            let ptr = relay(input.as_ptr());
            if ptr.is_null() {
                return Err("EventKit error".into());
            }
            let bytes = CStr::from_ptr(ptr).to_bytes().to_owned();
            free(ptr.cast());
            bytes
        }
    };
    let result: Value = serde_json::from_slice(&data).map_err(|e| e.to_string())?;
    if !mail && result.is_string() {
        return Err(result.as_str().unwrap().into());
    }
    if result.is_null() {
        return Err("請重新連接服務".into());
    }
    Ok(result)
}
#[tauri::command]
async fn bridge(p: Value) -> Reply {
    engine::run(p).await
}
#[tauri::command]
async fn ping() -> bool {
    true
}
#[tauri::command]
async fn forecast(city: String) -> Reply {
    let coords = match city.as_str() {
        "台北" => "25.04&longitude=121.56",
        "中壢" => "24.96&longitude=121.22",
        "新竹" => "24.81&longitude=120.97",
        "台中" => "24.15&longitude=120.67",
        "台南" => "23&longitude=120.2",
        "高雄" => "22.63&longitude=120.30",
        _ => return Err("城市錯誤".into()),
    };
    let url=format!("https://api.open-meteo.com/v1/forecast?latitude={coords}&current=temperature_2m,weather_code,is_day&hourly=temperature_2m,precipitation_probability,weather_code&timezone=Asia%2FTaipei&forecast_days=2");
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .unwrap()
        .get(url)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::InstallLock::default())
        .invoke_handler(tauri::generate_handler![
            bridge,
            ping,
            engine::mail_view,
            cache::local_cache,
            icon::workspace_icon_thumbnail,
            forecast,
            updates::check_update,
            updates::install_update
        ])
        .run(tauri::generate_context!())
        .expect("Tauri startup");
}
#[test]
fn invalid_writes() {
    use serde_json::json;
    assert!(validate(
        &json!({"op":"save","kind":"event","start":10,"end":9,"title":"a","notes":""})
    )
    .is_err());
    assert!(validate(&json!({"op":"done","kind":"task","value":true})).is_err());
    assert!(validate(&json!({"op":"done","kind":"task","id":"abc","value":false})).is_ok());
}

#[test]
fn requires_writable_destination_id() {
    let mut p = serde_json::json!({"kind":"event","op":"save","title":"Meeting","notes":"","start":1,"end":60001});
    assert!(validate(&p).is_err());
    p["sourceId"] = "calendar-1".into();
    assert!(validate(&p).is_ok());
    p["end"] = 0.into();
    assert!(validate(&p).is_err());
}
#[test]
fn validate_draft() {
    let mut p = serde_json::json!({"kind":"mail","op":"compose","to":["a@example.org"],"cc":[],"subject":"Test","body":"text"});
    assert!(validate(&p).is_ok());
    p["to"] = serde_json::json!(["a@example.org\nBcc: x@example.org"]);
    assert!(validate(&p).is_err());
    p["op"] = "send".into();
    assert!(validate(&p).is_err());
}
