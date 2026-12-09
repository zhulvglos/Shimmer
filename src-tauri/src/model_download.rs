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
pub fn open_model_download(window: tauri::WebviewWindow) -> Result<(), String> {
    crate::folder_data::check_main(&window)?;
    open_download_page()
}
