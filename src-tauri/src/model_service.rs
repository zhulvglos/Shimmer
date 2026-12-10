use crate::{folder_data::check_main, recording_storage, recordings::{self, Recording, TranscriptSegment, Transcription}};
use base64::{engine::general_purpose::STANDARD, Engine};
use tauri::Emitter;
use reqwest::{multipart, Client, Response, Url};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;

type Result<T> = std::result::Result<T, String>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelConfig {
    api_url: String,
    model_id: String,
    provider: Option<String>,
}

fn purpose(engine: &str) -> Result<&str> {
    match engine {
        "asr" => Ok("asr"),
        "asr-doubao" => Ok("asr-doubao"),
        "asr-storage" => Ok("asr-storage"),
        "summary" => Ok("summary"),
        _ => Err("未知模型用途".into()),
    }
}

#[cfg(windows)]
fn credential(engine: &str) -> Result<keyring::Entry> {
    keyring::Entry::new("com.shimmer.app", purpose(engine)?).map_err(|_| "无法访问 Windows 凭据管理器".into())
}

#[tauri::command]
pub fn set_model_key(window: tauri::WebviewWindow, engine: String, secret: String) -> Result<()> {
    check_main(&window)?;
    purpose(&engine)?;
    #[cfg(windows)]
    {
        let entry = credential(&engine)?;
        if secret.trim().is_empty() {
            match entry.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(_) => Err("无法删除 Windows 凭据".into()),
            }
        } else {
            entry.set_password(secret.trim()).map_err(|_| "无法保存到 Windows 凭据管理器".into())
        }
    }
    #[cfg(not(windows))]
    {
        let _ = secret;
        Err("Windows 凭据管理器仅在 Windows 安装版可用".into())
    }
}

#[tauri::command]
pub fn has_model_key(window: tauri::WebviewWindow, engine: String) -> Result<bool> {
    check_main(&window)?;
    Ok(stored_key(&engine)?.is_some())
}

pub(crate) fn stored_key(engine: &str) -> Result<Option<String>> {
    purpose(engine)?;
    #[cfg(windows)]
    {
        match credential(engine)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("无法读取 Windows 凭据".into()),
        }
    }
    #[cfg(not(windows))]
    Ok(None)
}

fn model_key(engine: &str) -> Result<String> {
    stored_key(engine)?.ok_or_else(|| "请先在 Windows 版设置中保存 API Key".into())
}

fn endpoint(config: &ModelConfig, engine: &str) -> Result<Url> {
    if config.model_id.trim().is_empty() { return Err("请填写模型 ID".into()); }
    let mut url = Url::parse(config.api_url.trim()).map_err(|_| "请填写有效的 API 地址")?;
    let trusted_scheme = url.scheme() == "https" || (
        url.scheme() == "http" && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")));
    if !trusted_scheme || !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() {
        return Err("模型地址应使用 HTTPS，且地址中不要填入凭据".into());
    }
    let route = if engine == "asr" { "audio/transcriptions" } else { "chat/completions" };
    let path = url.path().trim_end_matches('/');
    if path.is_empty() {
        url.set_path(&format!("/v1/{route}"));
    } else if path.ends_with("/v1") || path.ends_with("/v3") || path.ends_with("/compatible-mode") {
        url.set_path(&format!("{path}/{route}"));
    }
    Ok(url)
}

fn client(timeout: u64) -> Result<Client> {
    Client::builder().timeout(Duration::from_secs(timeout))
        .connect_timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build().map_err(|_| "无法启动网络请求".into())
}

fn network_error(error: reqwest::Error) -> String {
    if error.is_timeout() { "连接模型服务超时".into() }
    else { "无法连接模型服务，请检查网络和 API 地址".into() }
}

async fn body(response: Response) -> Result<Value> {
    let status = response.status();
    if !status.is_success() {
        let reason = match status.as_u16() {
            401 | 403 => "请检查 API Key 和模型权限",
            404 => "请检查 API 地址和模型 ID",
            413 => "音频超过服务端大小限制",
            429 => "请检查服务额度或稍后重试",
            _ => "请检查模型配置或稍后重试",
        };
        return Err(format!("模型服务返回 {status}，{reason}"));
    }
    response.json::<Value>().await.map_err(|_| "模型返回的数据格式无法读取".into())
}

fn text_at(value: &Value, pointer: &str) -> Result<String> {
    value.pointer(pointer).and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty())
        .map(str::to_owned).ok_or_else(|| "模型没有返回可用的文字，请检查模型类型或更换音频".into())
}

async fn transcribe(config: &ModelConfig, key: &str, audio: Vec<u8>, test: bool) -> Result<String> {
    let url = endpoint(config, "asr")?;
    let wav = audio.starts_with(b"RIFF");
    let request = client(if test { 30 } else { 300 })?.post(url);
    let part = multipart::Part::bytes(audio)
        .file_name(if wav { "shimmer-test.wav" } else { "shimmer-recording.webm" })
        .mime_str(if wav { "audio/wav" } else { "audio/webm" }).map_err(|_| "音频格式无效")?;
    let fields = multipart::Form::new().text("model", config.model_id.trim().to_owned()).part("file", part);
    let result = body(request.bearer_auth(key).multipart(fields).send().await.map_err(network_error)?).await?;
    text_at(&result, "/text")
}

const DOUBAO_SUBMIT: &str = "https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit";
const DOUBAO_QUERY: &str = "https://openspeech.bytedance.com/api/v3/auc/bigmodel/query";
const DOUBAO_RESOURCE: &str = "volc.seedasr.auc";
const DOUBAO_SAMPLE: &str = "https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/samples/jfk.wav";

fn is_doubao(config: &ModelConfig) -> bool {
    config.provider.as_deref() == Some("doubao-file-v2")
}

fn doubao_status(response: &Response) -> Result<&str> {
    let code = response.headers().get("X-Api-Status-Code").and_then(|value| value.to_str().ok());
    if !response.status().is_success() {
        return Err(format!("豆包返回 HTTP {}。请检查 API Key、模型权限和额度。", response.status().as_u16()));
    }
    match code {
        Some(status @ ("20000000" | "20000001" | "20000002")) => Ok(status),
        Some("20000003") => Err("豆包未检测到人声".into()),
        Some("45000151") => Err("豆包无法识别音频格式，请用闪念导出的 WAV".into()),
        Some("45000132") => Err("音频超过豆包的文件大小限制".into()),
        Some("55000031" | "45000002") => Err("豆包未读到有效音频，请检查 WAV 链接和有效期".into()),
        Some(status) => Err(format!("豆包任务失败（{status}），请检查音频链接、模型服务和额度")),
        None => Err("豆包接口未返回任务状态".into()),
    }
}

async fn transcribe_doubao(window: &tauri::WebviewWindow, key: &str, audio_url: &str, test: bool) -> Result<Transcription> {
    let audio_url = Url::parse(audio_url)
        .map_err(|_| "请提供豆包服务可直接访问的 HTTPS WAV 链接")?;
    if audio_url.scheme() != "https" || audio_url.host_str().is_none()
        || !audio_url.username().is_empty() || audio_url.password().is_some() || audio_url.fragment().is_some()
    {
        return Err("请提供有效的 HTTPS WAV 链接".into());
    }
    let client = client(18)?;
    let request_id = uuid::Uuid::new_v4().to_string();
    let request = |url: &'static str| client.post(url)
        .header("X-Api-Key", key)
        .header("X-Api-Resource-Id", DOUBAO_RESOURCE)
        .header("X-Api-Request-Id", request_id.as_str());
    let response = request(DOUBAO_SUBMIT).header("X-Api-Sequence", "-1")
        .json(&json!({
            "user": { "uid": "shimmer" },
            "audio": { "url": audio_url.as_str(), "format": "wav", "codec": "raw", "rate": 16000, "bits": 16, "channel": 1 },
            "request": { "model_name": "bigmodel", "enable_itn": true, "show_utterances": true, "enable_speaker_info": true }
        }))
        .send().await.map_err(network_error)?;
    if doubao_status(&response)? != "20000000" { return Err("豆包未确认提交任务".into()); }

    let event = if test { "shimmer-asr-test-progress" } else { "shimmer-asr-progress" };
    let _ = window.emit(event, "任务已提交，等待豆包返回转写结果…");
    let deadline = tokio::time::Instant::now() + Duration::from_secs(if test { 90 } else { 300 });
    while tokio::time::Instant::now() < deadline {
        tokio::time::sleep(Duration::from_secs(2)).await;
        let response = request(DOUBAO_QUERY).json(&json!({})).send().await.map_err(network_error)?;
        if doubao_status(&response)? == "20000000" {
            let result = body(response).await?;
            let sections = result.pointer("/result/utterances").and_then(Value::as_array);
            let segments = sections.into_iter().flatten().filter_map(|item| {
                let speaker = item.pointer("/additions/speaker").or_else(|| item.get("speaker"))
                    .and_then(|speaker| speaker.as_str().map(str::to_owned).or_else(|| speaker.as_u64().map(|id| id.to_string())));
                Some(TranscriptSegment {
                    text: item.get("text")?.as_str()?.to_owned(),
                    start_ms: item.get("start_time")?.as_u64()?,
                    speaker,
                })
            }).collect();
            return Ok(Transcription { text: text_at(&result, "/result/text")?, model: "豆包录音文件识别 2.0 · 标准版".into(), segments });
        }
    }
    if test {
        Err(format!("测试已提交，豆包尚未返回转写结果（任务 ID {request_id}）"))
    } else {
        Err(format!("豆包尚未返回转写结果（任务 ID {request_id}），原录音已保留，可重试"))
    }
}

async fn summarize(config: &ModelConfig, key: &str, transcript: &str, test: bool) -> Result<String> {
    let url = endpoint(config, "summary")?;
    let result = body(client(if test { 30 } else { 180 })?.post(url).bearer_auth(key).json(&json!({
        "model": config.model_id.trim(),
        "messages": [
            {"role":"system","content":"请用中文概括这份录音的核心内容和明确提到的待办。准确保留事实，不补充未提及的信息。"},
            {"role":"user","content":transcript}
        ]
    })).send().await.map_err(network_error)?).await?;
    text_at(&result, "/choices/0/message/content")
}

#[tauri::command]
pub async fn test_model_connection(window: tauri::WebviewWindow, engine: String, config: ModelConfig) -> Result<String> {
    check_main(&window)?;
    if engine == "asr" && is_doubao(&config) {
        return transcribe_doubao(&window, &model_key("asr-doubao")?, DOUBAO_SAMPLE, true).await.map(|result| result.text);
    }
    let key = model_key(&engine)?;
    match engine.as_str() {
        "asr" => transcribe(&config, &key, include_bytes!("../audio/connection-test.wav").to_vec(), true).await,
        "summary" => summarize(&config, &key, "测试录音内容。今天已完成项目计划，明天下午两点确认交付日期。", true).await,
        _ => Err("未知模型用途".into()),
    }
}

#[tauri::command]
pub async fn transcribe_recording(window: tauri::WebviewWindow, folder: String, id: String, config: ModelConfig, wav: Option<String>) -> Result<Recording> {
    check_main(&window)?;
    let result = async {
        if is_doubao(&config) {
            recordings::check_recording_available(&folder, &id).await?;
            let key = model_key("asr-doubao")?;
            let encoded = wav.ok_or("没有收到转写用音频")?;
            if encoded.len() > 128 * 1024 * 1024 { return Err("录音转换后超过 96 MB".into()); }
            let audio = STANDARD.decode(encoded).map_err(|_| "无法读取转写用音频")?;
            if !(audio.starts_with(b"RIFF") && audio.get(8..12) == Some(&b"WAVE"[..])) { return Err("转写用 WAV 格式无效".into()); }
            let temporary = recording_storage::upload(audio).await?;
            let response = transcribe_doubao(&window, &key, temporary.url.as_str(), false).await;
            temporary.clear().await;
            return response;
        }
        let key = model_key("asr")?;
        let bytes = recordings::load_audio(folder.clone(), id.clone()).await?;
        let text = transcribe(&config, &key, bytes, false).await?;
        Ok(Transcription { text, model: config.model_id.clone(), segments: Vec::new() })
    }.await;
    match result {
        Ok(text) => recordings::save_transcription(folder, id, Some(text)).await,
        Err(err) => {
            let _ = recordings::save_transcription(folder, id, None).await;
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn summarize_recording(window: tauri::WebviewWindow, folder: String, id: String, config: ModelConfig) -> Result<Recording> {
    check_main(&window)?;
    let key = model_key("summary")?;
    let transcript = recordings::transcript(&folder, &id).await?;
    let summary = summarize(&config, &key, &transcript, false).await?;
    recordings::update(folder, id, "summary", Some(summary)).await
}
