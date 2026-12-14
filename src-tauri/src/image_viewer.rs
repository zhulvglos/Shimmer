use serde::Serialize;
use std::sync::Mutex;
use tauri::{Manager, PhysicalPosition, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

type Result<T> = std::result::Result<T, String>;
const LABEL: &str = "shimmer-image-viewer";

#[derive(Clone, Serialize)]
pub struct Picture {
    source: String,
    name: String,
    #[serde(skip)]
    ready: bool,
}

#[derive(Default)]
pub struct Pictures(Mutex<Option<Picture>>);

fn remove_picture(app: &tauri::AppHandle) {
    if let Ok(mut pictures) = app.state::<Pictures>().0.lock() {
        *pictures = None;
    }
}

#[tauri::command]
pub async fn open_note_image(window: WebviewWindow, source: String, name: String) -> Result<()> {
    if window.label() != "main" && !window.label().starts_with("shimmer-float-") {
        return Err("请从笔记打开图片".into());
    }
    let (prefix, bytes) = source.split_once(',').ok_or("图片格式无效")?;
    if !matches!(prefix, "data:image/png;base64" | "data:image/jpeg;base64" | "data:image/gif;base64" |
        "data:image/webp;base64" | "data:image/bmp;base64") || bytes.is_empty() ||
        bytes.len() > (8 * 1024 * 1024 + 2) / 3 * 4 ||
        !bytes.bytes().all(|b| b.is_ascii_alphanumeric() || b"+/=".contains(&b)) {
        return Err("图片格式无效或超过大小限制".into());
    }
    let app = window.app_handle().clone();
    if let Some(viewer) = app.get_webview_window(LABEL) {
        viewer.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }
    let state = app.state::<Pictures>();
    {
        let mut pictures = state.0.lock().map_err(|_| "无法打开图片预览")?;
        if pictures.is_some() { return Ok(()); }
        *pictures = Some(Picture { source, name: name.chars().take(240).collect(), ready: false });
    }

    let result = (|| -> Result<()> {
        let viewer = WebviewWindowBuilder::new(&app, LABEL,
            WebviewUrl::App("index.html?imageViewer=1".into()))
            .title("闪念图片预览")
            .decorations(false)
            .visible(false)
            .focused(false)
            .skip_taskbar(true)
            .always_on_top(true)
            .parent(&window).map_err(|e| e.to_string())?
            .build().map_err(|e| e.to_string())?;
        let lifecycle = app.clone();
        let owner_label = window.label().to_owned();
        viewer.on_window_event(move |event| {
            if matches!(event, WindowEvent::Destroyed) {
                remove_picture(&lifecycle);
                if let Some(owner) = lifecycle.get_webview_window(&owner_label) {
                    let _ = owner.set_focus();
                }
            }
        });
        let placement = (|| -> Result<()> {
            if let Ok(Some(monitor)) = window.current_monitor() {
                let pos = monitor.position();
                viewer.set_position(PhysicalPosition::new(pos.x + 16, pos.y + 16))
                    .map_err(|e| e.to_string())?;
            }
            viewer.set_fullscreen(true).map_err(|e| e.to_string())
        })();
        if placement.is_err() { let _ = viewer.destroy(); }
        placement
    })();
    if result.is_err() { remove_picture(&app); }
    else if let Ok(mut pictures) = state.0.lock() {
        if let Some(picture) = pictures.as_mut() { picture.ready = true; }
    }
    result
}

#[tauri::command]
pub async fn read_note_image(window: WebviewWindow, pictures: State<'_, Pictures>) -> Result<Picture> {
    if window.label() != LABEL { return Err("图片预览窗口无效".into()); }
    // WebView2 can finish loading while the native window is still moving to the source monitor.
    for _ in 0..150 {
        {
            let map = pictures.0.lock().map_err(|_| "无法读取图片")?;
            let picture = map.as_ref().ok_or("没有可预览的图片")?;
            if picture.ready { return Ok(picture.clone()); }
        }
        tokio::time::sleep(std::time::Duration::from_millis(16)).await;
    }
    Err("图片预览窗口未就绪".into())
}

#[tauri::command]
pub fn show_note_image(window: WebviewWindow) -> Result<()> {
    if window.label() != LABEL { return Err("图片预览窗口无效".into()); }
    window.show().and_then(|()| window.set_focus()).map_err(|e| e.to_string())
}
