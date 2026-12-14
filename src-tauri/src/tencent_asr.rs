use crate::{model_service::network_error, recordings::{TranscriptSegment, Transcription}};
use base64::{engine::general_purpose::STANDARD, Engine};
use hmac::{Hmac, Mac};
use reqwest::{Client, Url};
use serde::Deserialize;
use sha1::Sha1;
use std::time::{SystemTime, UNIX_EPOCH};

const ENDPOINT: &str = "https://asr.cloud.tencent.com/asr/flash/v1";

#[derive(Deserialize)]
struct FlashResult {
    code: i64,
    request_id: Option<String>,
    #[serde(default)]
    flash_result: Vec<Channel>,
}

#[derive(Deserialize)]
struct Channel {
    text: String,
    #[serde(default)]
    sentence_list: Vec<Sentence>,
}

#[derive(Deserialize)]
struct Sentence {
    text: String,
    start_time: u64,
    speaker_id: Option<i64>,
}

fn authorization(url: &Url, key: &str) -> Result<String, String> {
    let mut signature = Hmac::<Sha1>::new_from_slice(key.as_bytes()).map_err(|_| "腾讯云 SecretKey 无效")?;
    // Tencent signs the HTTP method and the URL without the scheme. Parameters are sorted by name.
    let origin = url.as_str().trim_start_matches("https://");
    signature.update(b"POST");
    signature.update(origin.as_bytes());
    Ok(STANDARD.encode(signature.finalize().into_bytes()))
}

pub async fn transcribe(
    client: &Client, endpoint: &str, model: &str, app_id: &str, secret_id: &str,
    key: &str, audio: Vec<u8>,
) -> Result<Transcription, String> {
    if endpoint.trim() != ENDPOINT || !matches!(model.trim(), "16k_zh" | "16k_yue" | "16k_en") {
        return Err("请选择腾讯云普通极速版的语言引擎和官方接口地址".into());
    }
    let app_id = app_id.trim();
    let secret_id = secret_id.trim();
    if app_id.is_empty() || !app_id.bytes().all(|c| c.is_ascii_digit())
        || secret_id.is_empty() || !secret_id.bytes().all(|c| c.is_ascii_alphanumeric())
    {
        return Err("请填写腾讯云 AppID 和 SecretId".into());
    }
    let timestamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_| "电脑时间不正确")?.as_secs();
    let mut url = Url::parse(&format!("{ENDPOINT}/{app_id}")).map_err(|_| "腾讯云 AppID 无效")?;
    url.query_pairs_mut()
        .append_pair("engine_type", model.trim())
        .append_pair("first_channel_only", "1")
        .append_pair("secretid", secret_id)
        .append_pair("speaker_diarization", if model.trim() == "16k_zh" { "1" } else { "0" })
        .append_pair("timestamp", &timestamp.to_string())
        .append_pair("voice_format", "wav");
    let signature = authorization(&url, key)?;
    let response = client.post(url).header("Authorization", signature)
        .header("Content-Type", "application/octet-stream").body(audio)
        .send().await.map_err(network_error)?;
    let status = response.status();
    let result: FlashResult = response.json().await.map_err(|_| format!("腾讯云未返回可读的结果（HTTP {status}）"))?;
    if result.code != 0 || !status.is_success() {
        if result.code == 4004 {
            return Err("腾讯云极速版转写额度已用完".into());
        }
        let id = result.request_id.filter(|id| id.len() <= 80 && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-'))
            .map(|id| format!("，请求 ID {id}")).unwrap_or_default();
        return Err(format!("腾讯云转写失败（HTTP {}，服务错误码 {}{id}）", status.as_u16(), result.code));
    }
    let text = result.flash_result.iter().map(|channel| channel.text.trim())
        .filter(|text| !text.is_empty()).collect::<Vec<_>>().join("\n");
    if text.is_empty() { return Err("腾讯云没有返回可用的文字".into()); }
    let segments = result.flash_result.into_iter().flat_map(|channel| channel.sentence_list)
        .map(|sentence| TranscriptSegment {
            text: sentence.text,
            start_ms: sentence.start_time,
            speaker: sentence.speaker_id.filter(|id| *id >= 0 && model.trim() == "16k_zh")
                .map(|id| id.to_string()),
        }).collect();
    Ok(Transcription { text, model: "腾讯云录音文件识别 · 普通极速版".into(), segments, warning: None })
}

pub fn live_url(app_id: &str, secret_id: &str, key: &str) -> Result<String, String> {
    if app_id.is_empty() || !app_id.bytes().all(|c| c.is_ascii_digit())
        || secret_id.is_empty() || !secret_id.bytes().all(|c| c.is_ascii_alphanumeric())
    {
        return Err("请填写腾讯云 AppID 和 SecretId".into());
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_| "电脑时间不正确")?;
    let timestamp = now.as_secs();
    let mut url = Url::parse(&format!("wss://asr.cloud.tencent.com/asr/v2/{app_id}"))
        .map_err(|_| "腾讯云 AppID 无效")?;
    url.query_pairs_mut()
        .append_pair("engine_model_type", "16k_zh")
        .append_pair("expired", &(timestamp + 300).to_string())
        .append_pair("filter_empty_result", "1")
        .append_pair("needvad", "1")
        .append_pair("nonce", &now.subsec_nanos().to_string())
        .append_pair("secretid", secret_id)
        .append_pair("timestamp", &timestamp.to_string())
        .append_pair("voice_format", "1")
        .append_pair("voice_id", &uuid::Uuid::new_v4().to_string());
    let mut signature = Hmac::<Sha1>::new_from_slice(key.as_bytes()).map_err(|_| "腾讯云 SecretKey 无效")?;
    signature.update(url.as_str().trim_start_matches("wss://").as_bytes());
    url.query_pairs_mut().append_pair("signature", &STANDARD.encode(signature.finalize().into_bytes()));
    Ok(url.to_string())
}
