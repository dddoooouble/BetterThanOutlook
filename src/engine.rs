// Acquire before spawn_blocking so queued Mail requests do not consume workers.
use super::*;
use std::sync::atomic::{AtomicU64, Ordering};
use tokio::sync::Semaphore;
static SLOTS: Semaphore = Semaphore::const_new(2);
static VIEW: AtomicU64 = AtomicU64::new(0);
#[tauri::command]
pub fn mail_view(rev: u64) {
    VIEW.fetch_max(rev, Ordering::SeqCst);
}
pub async fn run(p: Value) -> Reply {
    let mail = p["kind"] == "mail";
    let permit = if mail {
        Some(SLOTS.acquire().await.map_err(|e| e.to_string())?)
    } else {
        None
    };
    if let Some(rev) = p["view"].as_u64() {
        if rev < VIEW.load(Ordering::SeqCst) {
            return Err("已切換信箱".into());
        }
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        let t = std::time::Instant::now();
        let mut value = sync(p)?;
        if mail && value.is_object() {
            value["providerMs"] = (t.elapsed().as_millis() as u64).into();
        }
        Ok(value)
    })
    .await
    .map_err(|e| e.to_string())?
}
