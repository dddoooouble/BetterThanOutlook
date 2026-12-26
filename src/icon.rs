use std::ffi::{c_char, CStr};
use tauri::ipc::{InvokeBody, Request};

const MAX_IMAGE_BYTES: usize = 32 * 1024 * 1024;

extern "C" {
    fn relay_icon_thumbnail(bytes: *const u8, length: usize) -> *mut c_char;
}

fn thumbnail(bytes: &[u8]) -> Option<String> {
    let encoded = unsafe { relay_icon_thumbnail(bytes.as_ptr(), bytes.len()) };
    if encoded.is_null() {
        return None;
    }
    let png = unsafe { CStr::from_ptr(encoded) }.to_string_lossy();
    let url = format!("data:image/png;base64,{png}");
    unsafe { libc::free(encoded.cast()) };
    Some(url)
}

#[tauri::command]
pub async fn workspace_icon_thumbnail(request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected image bytes".into());
    };
    if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
        return Err("Invalid image size".into());
    }
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || thumbnail(&bytes))
        .await
        .map_err(|err| err.to_string())?
        .ok_or_else(|| "This image could not be decoded".into())
}

#[test]
fn imageio_thumbnail_accepts_png_and_rejects_corrupt_data() {
    let png = include_bytes!("../icons/icon.png");
    assert!(thumbnail(png)
        .unwrap()
        .starts_with("data:image/png;base64,iVBOR"));
    assert!(thumbnail(b"not an image").is_none());
}
