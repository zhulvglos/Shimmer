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
    #[serde(default)]
    updated_at: u64,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    meeting: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    recorded_local: Option<String>,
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
    let mut record: Recording = serde_json::from_slice(&bytes).map_err(|_| "录音记录无法读取")?;
    if record.updated_at == 0 {
        let changed = fs::metadata(metadata(folder, id)?).ok().and_then(|file| file.modified().ok())
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|time| time.as_millis() as u64).unwrap_or_default();
        record.updated_at = record.created_at.max(changed);
    }
    Ok(record)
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
    created_at: u64, duration: u64, audio: String, live_captions: Option<Vec<TranscriptSegment>>, had_live_captions: Option<bool>, recorded_local: Option<String>) -> Result<Recording> {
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
            id, created_at, updated_at: now_ms().max(created_at), duration, path, title: None, transcript_model: None, transcript_segments: Vec::new(), live_captions: live_captions.unwrap_or_default(), had_live_captions: had_live_captions.unwrap_or(false), deleted: false, transcript: None, summary: None, meeting: None, recorded_local, transcribe_failed: false, transcription_error: None, transcription_warning: None,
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
        recording.updated_at = now_ms().max(recording.updated_at.saturating_add(1));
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
                recording.meeting = None;
                recording.transcription_error = None;
                recording.transcription_warning = result.warning;
            }
            Err(error) => recording.transcription_error = Some(error),
        }
        Ok(())
    }).await
}

pub async fn save_meeting(folder: String, id: String, source: String, summary: String, meeting: serde_json::Value) -> Result<Recording> {
    edit(folder, id, move |recording| {
        let current = recording.transcript.clone().unwrap_or_else(||
            recording.live_captions.iter().map(|x| x.text.as_str()).collect::<Vec<_>>().join("\n"));
        if recording.deleted || current != source {
            return Err("录音已删除或转写已变化，请重新检查原文".into());
        }
        recording.summary = Some(summary);
        recording.meeting = Some(meeting);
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
            let stamp = Deletion {
                removed_at: now_ms().max(recording.updated_at.saturating_add(1)),
                audio: audio_digest_for_record(&folder, &recording).ok(),
            };
            save_deletion(&folder, id, &stamp)?;
            discard_recording(&folder, &recording)?;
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

const AUDIO_LIMIT: u64 = 96 * 1024 * 1024;

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
        .map(|value| value.as_millis() as u64).unwrap_or(1)
}

pub(crate) fn digest_audio(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    format!("{:x}", Sha256::digest(bytes))
}

pub(crate) fn valid_audio_key(key: &str) -> bool {
    let Some((origin, hash)) = key.split_at_checked(36).and_then(|(id, hash)| hash.strip_prefix('-').map(|hash| (id, hash))) else {
        return false;
    };
    uuid::Uuid::parse_str(origin).is_ok() && hash.len() == 64 &&
        hash.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn audio_for_record(folder: &Path, recording: &Recording) -> Result<Vec<u8>> {
    use std::io::Read;
    let mut bytes = Vec::new();
    let file = fs::File::open(folder.join(&recording.path)).map_err(|_| "找不到原录音文件")?;
    file.take(AUDIO_LIMIT + 1).read_to_end(&mut bytes).map_err(|_| "无法读取原录音")?;
    if bytes.len() as u64 > AUDIO_LIMIT { return Err("单条录音超过 96 MB 同步上限".into()); }
    if !bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) { return Err("录音文件格式无效".into()); }
    Ok(bytes)
}

fn audio_digest_for_record(folder: &Path, record: &Recording) -> Result<String> {
    let hash = digest_audio(&audio_for_record(folder, record)?);
    // A downloaded conflict copy reuses the original immutable audio object.
    let existing = record.path.file_stem().and_then(|name| name.to_str())
        .and_then(|name| name.strip_prefix("同步-"))
        .and_then(|name| name.strip_prefix(&record.id))
        .and_then(|name| name.strip_prefix('-'));
    if let Some(key) = existing.filter(|key| valid_audio_key(key) && key.ends_with(&hash)) {
        return Ok(key.to_owned());
    }
    Ok(format!("{}-{hash}", record.id))
}

pub(crate) async fn audio_for_sync(folder: String, id: String, key: String) -> Result<Vec<u8>> {
    tauri::async_runtime::spawn_blocking(move || {
        let folder = absolute(folder)?;
        let bytes = audio_for_record(&folder, &read(&folder, &id)?)?;
        if !valid_audio_key(&key) || !key.ends_with(&digest_audio(&bytes)) { return Err("本地录音已变更，请重新同步".into()); }
        Ok(bytes)
    }).await.map_err(|err| err.to_string())?
}

fn synced_audio_path(folder: &Path, id: &str, key: &str) -> Result<PathBuf> {
    metadata(folder, id)?;
    if !valid_audio_key(key) { return Err("云端录音标识无效".into()); }
    Ok(PathBuf::from("recordings").join(format!("同步-{id}-{key}.webm")))
}

pub(crate) async fn stage_sync_audio(folder: String, id: String, key: String, bytes: Vec<u8>) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let folder = absolute(folder)?;
        if !folder.join("shimmer.json").is_file() { return Err("本地数据目录不可用".into()); }
        if !bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) || !valid_audio_key(&key) || !key.ends_with(&digest_audio(&bytes)) {
            return Err("云端录音校验失败，请重新同步".into());
        }
        let path = folder.join(synced_audio_path(&folder, &id, &key)?);
        fs::create_dir_all(folder.join("recordings")).map_err(|e| e.to_string())?;
        atomic_write(&path, &bytes, true)
    }).await.map_err(|err| err.to_string())?
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Deletion {
    removed_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    audio: Option<String>,
}

fn deletion_path(folder: &Path, id: &str) -> Result<PathBuf> {
    Ok(metadata(folder, id)?.with_extension("deleted"))
}

fn save_deletion(folder: &Path, id: &str, stamp: &Deletion) -> Result<()> {
    let path = deletion_path(folder, id)?;
    fs::create_dir_all(folder.join("recordings-index")).map_err(|e| e.to_string())?;
    let bytes = serde_json::to_vec(stamp).map_err(|e| e.to_string())?;
    atomic_write(&path, &bytes, true)
}

fn discard_recording(folder: &Path, recording: &Recording) -> Result<()> {
    let path = folder.join(&recording.path);
    if path.is_file() { fs::remove_file(path).map_err(|_| "录音文件删除失败")?; }
    fs::remove_file(metadata(folder, &recording.id)?).map_err(|_| "录音记录删除失败")?;
    Ok(())
}

fn read_sync_state(folder: &Path) -> Result<serde_json::Map<String, serde_json::Value>> {
    let mut state = serde_json::Map::new();
    let files = match fs::read_dir(folder.join("recordings-index")) {
        Ok(files) => files,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(state),
        Err(error) => return Err(error.to_string()),
    };
    for file in files {
        let path = file.map_err(|e| e.to_string())?.path();
        let Some(id) = path.file_stem().and_then(|name| name.to_str()) else { continue; };
        let revision = if path.extension().is_some_and(|ext| ext == "json") {
            let row = read(folder, id)?;
            if let Ok(bytes) = fs::read(deletion_path(folder, id)?) {
                let gone: Deletion = serde_json::from_slice(&bytes).map_err(|_| "本地录音删除记录无效")?;
                if gone.removed_at >= row.updated_at { continue; }
            }
            let audio = audio_digest_for_record(folder, &row)?;
            let mut value = serde_json::to_value(row).map_err(|e| e.to_string())?;
            let object = value.as_object_mut().ok_or("录音格式无效")?;
            object.remove("path");
            object.insert("audio".into(), serde_json::Value::String(audio));
            value
        } else if path.extension().is_some_and(|ext| ext == "deleted") {
            let bytes = fs::read(path.clone()).map_err(|e| e.to_string())?;
            let gone: Deletion = serde_json::from_slice(&bytes).map_err(|_| "本地录音删除记录无效")?;
            if metadata(folder, id)?.is_file() && read(folder, id)?.updated_at > gone.removed_at { continue; }
            serde_json::to_value(gone).map_err(|e| e.to_string())?
        } else { continue; };
        state.insert(id.into(), revision);
    }
    Ok(state)
}

#[tauri::command]
pub async fn read_recording_sync_state(window: tauri::WebviewWindow, folder: String)
    -> Result<serde_json::Map<String, serde_json::Value>> {
    check_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = WRITES.lock().map_err(|_| "录音索引正在写入")?;
        read_sync_state(&absolute(folder)?)
    }).await.map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn apply_recording_sync(window: tauri::WebviewWindow, folder: String,
    expected: serde_json::Map<String, serde_json::Value>, entries: serde_json::Map<String, serde_json::Value>) -> Result<()> {
    check_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = WRITES.lock().map_err(|_| "录音索引正在写入")?;
        let folder = absolute(folder)?;
        if read_sync_state(&folder)? != expected { return Err("同步期间本地录音有新改动，请再同步一次".into()); }
        for (id, value) in entries {
            let index = metadata(&folder, &id)?;
            if expected.get(&id) == Some(&value) && (value.get("removedAt").is_none() || !index.is_file()) {
                continue;
            }
            if let Some(removed_at) = value.get("removedAt").and_then(|v| v.as_u64()) {
                let stamp = Deletion { removed_at, audio: value.get("audio").and_then(|v| v.as_str()).map(str::to_owned) };
                save_deletion(&folder, &id, &stamp)?;
                if index.is_file() { discard_recording(&folder, &read(&folder, &id)?)?; }
                continue;
            }
            let key = value.get("audio").and_then(|v| v.as_str()).ok_or("云端录音缺少音频标识")?.to_owned();
            let path = if index.is_file() && expected.get(&id).and_then(|v| v.get("audio")).and_then(|v| v.as_str()) == Some(key.as_str()) {
                read(&folder, &id)?.path
            } else {
                synced_audio_path(&folder, &id, &key)?
            };
            if !folder.join(&path).is_file() { return Err("录音尚未下载完整，请重试同步".into()); }
            let mut row = value;
            row.as_object_mut().ok_or("录音格式无效")?.insert("path".into(),
                serde_json::to_value(path).map_err(|e| e.to_string())?);
            let record: Recording = serde_json::from_value(row).map_err(|_| "云端录音格式无效")?;
            if record.id != id { return Err("云端录音 ID 不匹配".into()); }
            fs::create_dir_all(folder.join("recordings-index")).map_err(|e| e.to_string())?;
            write(&folder, &record, index.is_file())?;
        }
        Ok(())
    }).await.map_err(|err| err.to_string())?
}
