use base64::{engine::general_purpose::STANDARD, Engine};
use tauri::Manager;
use std::{
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
};

const DATA_FILE: &str = "shimmer.json";
const MAX_BYTES: u64 = 96 * 1024 * 1024;
type Result<T> = std::result::Result<T, String>;

pub(crate) fn check_main(window: &tauri::WebviewWindow) -> Result<()> {
    if window.label() == "main" { Ok(()) } else { Err("只能从主窗口管理本地数据".into()) }
}

pub(crate) fn absolute(path: String) -> Result<PathBuf> {
    let path = PathBuf::from(path);
    if path.is_absolute() { Ok(path) } else { Err("请选择完整的本地路径".into()) }
}

fn account_folder(window: &tauri::WebviewWindow, folder: String) -> Result<PathBuf> {
    let folder = absolute(folder)?;
    if window.app_handle().config().identifier != "com.shimmer.sync-test" {
        return Ok(folder);
    }
    let root = window.app_handle().path().app_data_dir().map_err(|e| e.to_string())?;
    let outside = "同步测试版只能使用自己的测试数据文件夹";
    let name = folder.strip_prefix(&root).map_err(|_| outside)?;
    if !matches!(name.components().collect::<Vec<_>>().as_slice(), [std::path::Component::Normal(_)]) {
        return Err(outside.into());
    }
    if folder.exists() && (!folder.canonicalize().map_err(|e| e.to_string())?
        .starts_with(root.canonicalize().map_err(|e| e.to_string())?)) {
        return Err(outside.into());
    }
    Ok(folder)
}

fn read_limited(path: &Path) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    fs::File::open(path)?.take(MAX_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "文件超过 96 MB"));
    }
    Ok(bytes)
}

pub(crate) fn atomic_write(path: &Path, bytes: &[u8], replace: bool) -> Result<()> {
    if bytes.len() as u64 > MAX_BYTES { return Err("文件超过 96 MB".into()); }
    let parent = path.parent().ok_or("无法定位目标目录")?;
    let mut pending = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    pending.write_all(bytes).and_then(|_| pending.as_file().sync_all()).map_err(|e| e.to_string())?;
    if replace {
        pending.persist(path).map_err(|e| e.error.to_string())?;
    } else {
        pending.persist_noclobber(path).map_err(|e| e.error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn read_folder_data(window: tauri::WebviewWindow, folder: String) -> Result<Option<String>> {
    check_main(&window)?;
    let folder = account_folder(&window, folder)?;
    tauri::async_runtime::spawn_blocking(move || {
        if !folder.is_dir() { return Err("找不到数据目录，请重新选择".into()); }
        match read_limited(&folder.join(DATA_FILE)) {
            Ok(bytes) => String::from_utf8(bytes).map(Some).map_err(|e| e.to_string()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn write_folder_data(window: tauri::WebviewWindow, folder: String, data: String, mode: String) -> Result<()> {
    check_main(&window)?;
    let folder = account_folder(&window, folder)?;
    tauri::async_runtime::spawn_blocking(move || {
        match mode.as_str() {
            "create" => fs::create_dir_all(&folder).map_err(|e| e.to_string())?,
            "restore" => {
                let mut entries = fs::read_dir(&folder).map_err(|e| e.to_string())?;
                if entries.next().is_some() { return Err("请选择空文件夹，已有文件不会被覆盖".into()); }
            }
            "update" if folder.join(DATA_FILE).is_file() => (),
            _ => return Err("找不到原数据文件，未能保存".into()),
        }
        atomic_write(&folder.join(DATA_FILE), data.as_bytes(), mode == "update")
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn write_backup_file(window: tauri::WebviewWindow, path: String, archive: String) -> Result<()> {
    check_main(&window)?;
    let path = absolute(path)?;
    tauri::async_runtime::spawn_blocking(move || {
        if archive.len() as u64 > MAX_BYTES * 4 / 3 + 4 { return Err("备份超过 96 MB".into()); }
        let bytes = STANDARD.decode(archive).map_err(|e| e.to_string())?;
        atomic_write(&path, &bytes, false)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_backup_file(window: tauri::WebviewWindow, path: String) -> Result<String> {
    check_main(&window)?;
    let path = absolute(path)?;
    tauri::async_runtime::spawn_blocking(move || {
        read_limited(&path).map(|bytes| STANDARD.encode(bytes)).map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn write_content_export(window: tauri::WebviewWindow, path: String, content: String) -> Result<()> {
    check_main(&window)?;
    let path = absolute(path)?;
    tauri::async_runtime::spawn_blocking(move || atomic_write(&path, content.as_bytes(), true))
        .await
        .map_err(|error| error.to_string())?
}
