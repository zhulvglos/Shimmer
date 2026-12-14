const MODEL_URL: &str =
    "https://www.modelscope.cn/models/cloudlnk/whisper.cpp/file/view/master/ggml-large-v3.bin";

pub fn open_download_page() -> Result<(), String> {
    #[cfg(windows)]
    let browser = "explorer.exe";
    #[cfg(target_os = "macos")]
    let browser = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let browser = "xdg-open";
    std::process::Command::new(browser).arg(MODEL_URL).spawn()
        .map(|_| ()).map_err(|_| "无法打开阿里云模型下载页".into())
}

#[tauri::command]
pub fn open_external_url(window: tauri::WebviewWindow, url: String) -> Result<(), String> {
    crate::folder_data::check_main(&window)?;
    if !url.starts_with("https://") { return Err("只能打开 https 链接".into()); }
    #[cfg(windows)]
    let browser = "explorer.exe";
    #[cfg(target_os = "macos")]
    let browser = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let browser = "xdg-open";
    std::process::Command::new(browser).arg(&url).spawn()
        .map(|_| ()).map_err(|_| "无法打开浏览器".into())
}

#[tauri::command]
pub fn open_model_download(window: tauri::WebviewWindow) -> Result<(), String> {
    crate::folder_data::check_main(&window)?;
    open_download_page()
}

#[tauri::command]
pub async fn check_local_model_file(window: tauri::WebviewWindow, path: String) -> Result<(), String> {
    crate::folder_data::check_main(&window)?;
    let path = crate::folder_data::absolute(path)?;
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Read;
        if path.file_name().and_then(|name| name.to_str()) != Some("ggml-large-v3.bin") {
            return Err("请选择 ggml-large-v3.bin 模型文件".into());
        }
        let mut file = std::fs::File::open(path).map_err(|_| "无法打开模型文件")?;
        let mut signature = [0; 4];
        if file.metadata().map_err(|_| "无法读取模型文件")?.len() != 3_095_033_483
            || file.read_exact(&mut signature).is_err() || signature != *b"lmgg"
        {
            return Err("模型文件大小或格式有误，请检查下载是否完整".into());
        }
        Ok(())
    }).await.map_err(|err| err.to_string())?
}
