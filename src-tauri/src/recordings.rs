use crate::folder_data::{absolute, atomic_write, check_main};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{fs, path::{Path, PathBuf}, sync::Mutex};

static WRITES: Mutex<()> = Mutex::new(());

type Result<T> = std::result::Result<T, String>;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptSegment {
    pub text: String,
    pub start_ms: u64,
    pub speaker: Option<String>,
}

pub struct Transcription {
    pub text: String,
    pub model: String,
    pub segments: Vec<TranscriptSegment>,
    pub warning: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Recording {
    id: String,
    created_at: u64,
    duration: u64,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    transcript_model: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    transcript_segments: Vec<TranscriptSegment>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    live_captions: Vec<TranscriptSegment>,
    #[serde(default)]
    had_live_captions: bool,
    path: PathBuf,
    #[serde(default)]
    deleted: bool,
    #[serde(default)]
    transcript: Option<String>,
    #[serde(default)]
    summary: Option<String>,
    #[serde(default)]
    transcribe_failed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    transcription_error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    transcription_warning: Option<String>,
}

fn metadata(folder: &Path, id: &str) -> Result<PathBuf> {
    if id.len() != 36 || !id.chars().all(|ch| ch.is_ascii_hexdigit() || ch == '-') {
        return Err("录音 ID 无效".into());
    }
    Ok(folder.join("recordings-index").join(format!("{id}.json")))
}

fn read(folder: &Path, id: &str) -> Result<Recording> {
    let bytes = fs::read(metadata(folder, id)?).map_err(|_| "找不到这条录音记录")?;
    serde_json::from_slice(&bytes).map_err(|_| "录音记录无法读取".into())
}

fn write(folder: &Path, recording: &Recording, replace: bool) -> Result<()> {
    let path = metadata(folder, &recording.id)?;
    let bytes = serde_json::to_vec(recording).map_err(|err| err.to_string())?;
    atomic_write(&path, &bytes, replace)
}

pub async fn load_audio(folder: String, id: String) -> Result<Vec<u8>> {
    tauri::async_runtime::spawn_blocking(move || {
        let folder = absolute(folder)?;
        let recording = read(&folder, &id)?;
        let path = folder.join(&recording.path);
        if recording.deleted { return Err("录音已移到回收站".into()); }
        if fs::metadata(&path).map_err(|_| "原录音文件已移动或无法读取")?.len() > 96 * 1024 * 1024 {
            return Err("录音文件超过 96 MB".into());
        }
        fs::read(&path).map_err(|_| "原录音文件已移动或无法读取".into())
    }).await.map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn save_recording(window: tauri::WebviewWindow, folder: String, output: Option<String>, id: String,
    created_at: u64, duration: u64, audio: String, live_captions: Option<Vec<TranscriptSegment>>, had_live_captions: Option<bool>) -> Result<Recording> {
    check_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _write = WRITES.lock().map_err(|_| "录音数据库暂时无法写入")?;
        let folder = absolute(folder)?;
        if !folder.join("shimmer.json").is_file() { return Err("请先打开本地数据目录".into()); }
        let index = metadata(&folder, &id)?;
        if index.exists() { return read(&folder, &id).map(|recording| with_absolute_path(&folder, recording)); }
        let output = match output {
            None => PathBuf::from("recordings"),
            Some(path) => absolute(path)?,
        };
        fs::create_dir_all(folder.join(&output)).map_err(|err| err.to_string())?;
        fs::create_dir_all(folder.join("recordings-index")).map_err(|err| err.to_string())?;
        if audio.len() > 128 * 1024 * 1024 { return Err("录音文件超过 96 MB".into()); }
        let audio = STANDARD.decode(audio).map_err(|_| "音频编码无效")?;
        if !audio.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) { return Err("没有收到有效的录音数据".into()); }
        let path = output.join(format!("闪念-{created_at}-{id}.webm"));
        atomic_write(&folder.join(&path), &audio, false)?;
        let recording = Recording {
            id, created_at, duration, path, title: None, transcript_model: None, transcript_segments: Vec::new(), live_captions: live_captions.unwrap_or_default(), had_live_captions: had_live_captions.unwrap_or(false), deleted: false, transcript: None, summary: None, transcribe_failed: false, transcription_error: None, transcription_warning: None,
        };
        if let Err(error) = write(&folder, &recording, false) {
            let _ = fs::remove_file(folder.join(&recording.path));
            return Err(error);
        }
        Ok(with_absolute_path(&folder, recording))
    }).await.map_err(|err| err.to_string())?
}

fn with_absolute_path(folder: &Path, mut recording: Recording) -> Recording {
    recording.path = folder.join(recording.path);
    recording
}

#[tauri::command]
pub async fn list_recordings(window: tauri::WebviewWindow, folder: String) -> Result<Vec<Recording>> {
    check_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let folder = absolute(folder)?;
        let mut recordings = Vec::new();
        let entries = match fs::read_dir(folder.join("recordings-index")) {
            Ok(entries) => entries,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(recordings),
            Err(err) => return Err(err.to_string()),
        };
        for entry in entries {
            let entry = entry.map_err(|err| err.to_string())?;
            let path = entry.path();
            if path.extension().and_then(|ext| ext.to_str()) != Some("json") { continue; }
            if let Some(id) = path.file_stem().and_then(|stem| stem.to_str()) { recordings.push(with_absolute_path(&folder, read(&folder, id)?)); }
        }
        recordings.sort_by_key(|recording| std::cmp::Reverse(recording.created_at));
        Ok(recordings)
    }).await.map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn read_recording_audio(window: tauri::WebviewWindow, folder: String, id: String) -> Result<String> {
    check_main(&window)?;
    Ok(STANDARD.encode(load_audio(folder, id).await?))
}

#[tauri::command]
pub async fn export_recording_wav(window: tauri::WebviewWindow, path: String, audio: String) -> Result<()> {
    check_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = absolute(path)?;
        if !path.extension().and_then(|ext| ext.to_str()).is_some_and(|ext| ext.eq_ignore_ascii_case("wav")) {
            return Err("请选择 .wav 文件作为导出位置".into());
        }
        if audio.len() > 128 * 1024 * 1024 { return Err("WAV 文件超过 96 MB 导出上限".into()); }
        let bytes = STANDARD.decode(audio).map_err(|_| "无法读取转换后的 WAV")?;
        if !bytes.starts_with(b"RIFF") || bytes.get(8..12) != Some(&b"WAVE"[..]) {
            return Err("转换后的音频格式无效".into());
        }
        atomic_write(&path, &bytes, true)
    }).await.map_err(|err| err.to_string())?
}

pub async fn check_recording_available(folder: &str, id: &str) -> Result<()> {
    let folder = absolute(folder.to_owned())?;
    let id = id.to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let recording = read(&folder, &id)?;
        if recording.deleted { return Err("录音已移到回收站".into()); }
        if !folder.join(recording.path).is_file() { return Err("找不到原录音文件".into()); }
        Ok(())
    }).await.map_err(|err| err.to_string())?
}

pub async fn transcript(folder: &str, id: &str) -> Result<String> {
    let folder = absolute(folder.to_owned())?;
    let id = id.to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let recording = read(&folder, &id)?;
        if recording.deleted { return Err("录音已移到回收站".into()); }
        recording.transcript.or_else(|| {
            let text: Vec<_> = recording.live_captions.into_iter().map(|line| line.text).collect();
            if text.is_empty() { None } else { Some(text.join("\n")) }
        }).ok_or_else(|| "请先完成转写".into())
    }).await.map_err(|err| err.to_string())?
}

async fn edit(folder: String, id: String, update: impl FnOnce(&mut Recording) -> Result<()> + Send + 'static) -> Result<Recording> {
    tauri::async_runtime::spawn_blocking(move || {
        let folder = absolute(folder)?;
        let _write = WRITES.lock().map_err(|_| "录音数据库暂时无法写入")?;
        let mut recording = read(&folder, &id)?;
        update(&mut recording)?;
        write(&folder, &recording, true)?;
        Ok(with_absolute_path(&folder, recording))
    }).await.map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn move_recording_to_trash(window: tauri::WebviewWindow, folder: String, id: String, restore: bool) -> Result<Recording> {
    check_main(&window)?;
    update(folder, id, if restore { "restore" } else { "trash" }, None).await
}

pub async fn save_transcription(folder: String, id: String, content: Result<Transcription>) -> Result<Recording> {
    edit(folder, id, move |recording| {
        if recording.deleted { return Err("录音已移到回收站".into()); }
        recording.transcribe_failed = content.is_err();
        match content {
            Ok(result) => {
                recording.transcript = Some(result.text);
                recording.transcript_model = Some(result.model);
                recording.transcript_segments = result.segments;
                recording.summary = None;
                recording.transcription_error = None;
                recording.transcription_warning = result.warning;
            }
            Err(error) => recording.transcription_error = Some(error),
        }
        Ok(())
    }).await
}

pub async fn update(folder: String, id: String, action: &'static str, content: Option<String>) -> Result<Recording> {
    edit(folder, id, move |recording| {
        match action {
            "trash" => recording.deleted = true,
            "restore" => recording.deleted = false,
            "summary" if !recording.deleted => recording.summary = content,
            "rename" if !recording.deleted => recording.title = content,
            _ => return Err("录音状态已变更".into()),
        }
        Ok(())
    }).await
}

#[tauri::command]
pub async fn delete_recordings(window: tauri::WebviewWindow, folder: String, ids: Vec<String>) -> Result<()> {
    check_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _write = WRITES.lock().map_err(|_| "录音数据库暂时无法写入")?;
        let folder = absolute(folder)?;
        for id in &ids {
            let recording = read(&folder, id)?;
            if !recording.deleted { return Err("只能彻底删除回收站里的录音".into()); }
        }
        for id in &ids {
            let recording = read(&folder, id)?;
            let audio = folder.join(&recording.path);
            if audio.is_file() { fs::remove_file(&audio).map_err(|_| "录音文件删除失败")?; }
            fs::remove_file(metadata(&folder, id)?).map_err(|_| "录音记录删除失败")?;
        }
        Ok(())
    }).await.map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn rename_recording(window: tauri::WebviewWindow, folder: String, id: String, title: String) -> Result<Recording> {
    check_main(&window)?;
    let title = title.trim();
    if title.is_empty() || title.chars().count() > 120 { return Err("请输入 1 到 120 个字符的录音标题".into()); }
    update(folder, id, "rename", Some(title.to_owned())).await
}
