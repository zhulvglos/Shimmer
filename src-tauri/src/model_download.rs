const MODEL_URL: &str =
    "https://www.modelscope.cn/models/cloudlnk/whisper.cpp/file/view/master/ggml-large-v3.bin";

pub fn open_download_page() -> Result<(), String> {
    open_https(MODEL_URL)
}

fn open_https(address: &str) -> Result<(), String> {
    let url = tauri::Url::parse(address).map_err(|_| "网页链接无效")?;
    if url.scheme() != "https" || url.host_str().is_none() ||
        !url.username().is_empty() || url.password().is_some() {
        return Err("只能打开有效的 HTTPS 网页链接".into());
    }
    open_in_default_browser(url.as_str()).map_err(|_| "无法打开默认浏览器".into())
}

#[cfg(windows)]
fn open_in_default_browser(url: &str) -> Result<(), ()> {
    use std::ptr::null;
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

    let verb = [b'o' as u16, b'p' as u16, b'e' as u16, b'n' as u16, 0];
    let address: Vec<u16> = url.encode_utf16().chain(std::iter::once(0)).collect();
    // ShellExecute dispatches HTTPS to the registered browser and returns an error code <= 32.
    let result = unsafe {
        ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), address.as_ptr(), null(), null(), SW_SHOWNORMAL)
    };
    if (result as isize) > 32 { Ok(()) } else { Err(()) }
}

#[cfg(not(windows))]
fn open_in_default_browser(url: &str) -> Result<(), ()> {
    #[cfg(target_os = "macos")]
    let browser = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let browser = "xdg-open";
    std::process::Command::new(browser).arg(url).spawn()
        .map(|_| ()).map_err(|_| ())
}

#[tauri::command]
pub fn open_external_url(window: tauri::WebviewWindow, url: String) -> Result<(), String> {
    crate::folder_data::check_main(&window)?;
    open_https(&url)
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
