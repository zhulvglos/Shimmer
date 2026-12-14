#[tauri::command]
pub async fn copy_note_image(window: tauri::WebviewWindow, png: String) -> Result<(), String> {
    let label = window.label();
    if label != "main" && !label.starts_with("shimmer-float-") {
        return Err("请在笔记中复制图片".into());
    }
    #[cfg(windows)]
    {
        use base64::{engine::general_purpose::STANDARD, Engine};
        use std::borrow::Cow;
        tauri::async_runtime::spawn_blocking(move || {
            if png.len() > 64 * 1024 * 1024 { return Err("图片太大，无法复制".into()); }
            let bytes = STANDARD.decode(png).map_err(|_| "无法读取图片")?;
            if bytes.len() < 24 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") || &bytes[12..16] != b"IHDR" {
                return Err("图片格式无效".into());
            }
            let width = u32::from_be_bytes(bytes[16..20].try_into().map_err(|_| "无效图片宽度")?);
            let height = u32::from_be_bytes(bytes[20..24].try_into().map_err(|_| "无效图片高度")?);
            if width == 0 || height == 0 || u64::from(width) * u64::from(height) > 24_000_000 {
                return Err("图片尺寸太大，无法复制".into());
            }
            let image = tauri::image::Image::from_bytes(&bytes).map_err(|_| "无法解码图片")?;
            let mut clipboard = arboard::Clipboard::new().map_err(|_| "无法打开系统剪贴板")?;
            clipboard.set_image(arboard::ImageData {
                width: image.width() as usize,
                height: image.height() as usize,
                bytes: Cow::Borrowed(image.rgba()),
            }).map_err(|_| "无法写入系统剪贴板".into())
        }).await.map_err(|err| err.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = png;
        Err("系统剪贴板命令仅在 Windows 可用".into())
    }
}
