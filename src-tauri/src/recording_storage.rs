use crate::{folder_data::check_main, model_service};
use reqwest::{Client, Url};
use rusty_s3::{Bucket, Credentials, S3Action, UrlStyle};
use serde::{Deserialize, Serialize};
use std::time::Duration;

type Result<T> = std::result::Result<T, String>;

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageSettings {
    endpoint: String,
    bucket: String,
    region: String,
    access_key: String,
    virtual_host: bool,
}

#[derive(Clone, Serialize, Deserialize)]
struct StoredStorage {
    settings: StorageSettings,
    secret: String,
    // Existing 0.1.26 credentials have no enabled field. They migrate as
    // configured-but-not-formally-enabled, preserving the billing opt-in.
    #[serde(default)]
    enabled: bool,
}

fn storage(scope: Option<&str>) -> Result<Option<StoredStorage>> {
    model_service::stored_key("asr-storage", scope)?.map(|value| {
        serde_json::from_str(&value).map_err(|_| "暂存配置无法读取，请重新保存".into())
    }).transpose()
}

fn bucket(settings: &StorageSettings) -> Result<Bucket> {
    let endpoint = Url::parse(&settings.endpoint).map_err(|_| "请输入对象存储的 HTTPS 服务地址")?;
    if endpoint.scheme() != "https" || endpoint.path() != "/" || endpoint.query().is_some() || endpoint.fragment().is_some()
        || !endpoint.username().is_empty() || endpoint.password().is_some() || endpoint.host_str().is_none() {
        return Err("请输入对象存储的 HTTPS 服务地址，地址中无需带桶名或路径".into());
    }
    if settings.bucket.is_empty() || !settings.bucket.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, b'.' | b'-'))
        || settings.region.is_empty() || !settings.region.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        || settings.access_key.trim().is_empty() {
        return Err("请填写有效的存储桶名、区域和访问密钥 ID".into());
    }
    let style = if settings.virtual_host { UrlStyle::VirtualHost } else { UrlStyle::Path };
    Bucket::new(endpoint, style, settings.bucket.clone(), settings.region.clone()).map_err(|_| "对象存储配置无效".into())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageState {
    settings: Option<StorageSettings>,
    enabled: bool,
}

#[tauri::command]
pub fn read_recording_storage(window: tauri::WebviewWindow, scope: Option<String>) -> Result<StorageState> {
    check_main(&window)?;
    let stored = storage(scope.as_deref())?;
    Ok(StorageState {
        enabled: stored.as_ref().is_some_and(|stored| stored.enabled),
        settings: stored.map(|stored| stored.settings),
    })
}

#[tauri::command]
pub fn save_recording_storage(window: tauri::WebviewWindow, settings: Option<StorageSettings>, secret: Option<String>, scope: Option<String>) -> Result<()> {
    check_main(&window)?;
    let Some(settings) = settings else { return model_service::set_model_key(window, "asr-storage".into(), String::new(), scope); };
    bucket(&settings)?;
    let secret = secret.filter(|value| !value.trim().is_empty())
        .or_else(|| storage(scope.as_deref()).ok().flatten().filter(|old| old.settings.access_key == settings.access_key).map(|old| old.secret))
        .ok_or("请填写访问密钥 Secret")?;
    // Re-saving the same bucket preserves the formal opt-in. Changing the
    // destination bucket/account requires enabling again, so a configuration
    // edit cannot silently redirect billable uploads.
    let enabled = storage(scope.as_deref())?
        .is_some_and(|stored| stored.enabled && stored.settings == settings);
    let value = serde_json::to_string(&StoredStorage { settings, secret, enabled }).map_err(|_| "无法保存暂存配置")?;
    model_service::set_model_key(window, "asr-storage".into(), value, scope)
}

#[tauri::command]
pub fn set_recording_storage_enabled(window: tauri::WebviewWindow, enabled: bool, scope: Option<String>) -> Result<()> {
    check_main(&window)?;
    let mut stored = storage(scope.as_deref())?.ok_or("请先保存豆包 API Key 和火山 TOS 配置")?;
    bucket(&stored.settings)?;
    if enabled && model_service::stored_key("asr-doubao", scope.as_deref())?.is_none() {
        return Err("请先保存豆包 API Key，再启用正式转写".into());
    }
    stored.enabled = enabled;
    let value = serde_json::to_string(&stored).map_err(|_| "无法保存豆包启用状态")?;
    model_service::set_model_key(window, "asr-storage".into(), value, scope)
}

pub fn doubao_enabled(scope: Option<&str>) -> Result<bool> {
    Ok(storage(scope)?.is_some_and(|stored| stored.enabled))
}

fn xml_tag(body: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = body.find(&open)? + open.len();
    let end = body[start..].find(&close)? + start;
    let value = body[start..end].trim();
    if value.is_empty() { None } else { Some(value.to_owned()) }
}

// Surface the TOS error code/message instead of only the HTTP status, so a
// failure distinguishes AccessDenied from SignatureDoesNotMatch etc.
fn tos_detail(status: u16, body: &str) -> String {
    match (xml_tag(body, "Code"), xml_tag(body, "Message")) {
        (Some(code), Some(message)) => format!("HTTP {status}，TOS 错误码 {code}：{message}"),
        (Some(code), None) => format!("HTTP {status}，TOS 错误码 {code}"),
        _ => format!("HTTP {status}"),
    }
}

pub struct TemporaryAudio {
    client: Client,
    pub url: Url,
    delete_url: Url,
}

impl TemporaryAudio {
    async fn clear_ref(&self) -> (bool, Option<String>) {
        let mut detail = None;
        for _ in 0..2 {
            match self.client.delete(self.delete_url.clone()).send().await {
                Ok(response) if response.status().is_success() => return (true, None),
                Ok(response) => {
                    let status = response.status().as_u16();
                    let body = response.text().await.unwrap_or_default();
                    detail = Some(tos_detail(status, &body));
                }
                Err(_) => {}
            }
        }
        (false, detail)
    }

    pub async fn clear(self) -> (bool, Option<String>) {
        self.clear_ref().await
    }
}

pub async fn upload(audio: Vec<u8>, scope: Option<&str>) -> Result<TemporaryAudio> {
    let stored = storage(scope)?.ok_or("上传临时文件失败：请先在设置 → 转写引擎配置豆包录音暂存")?;
    let bucket = bucket(&stored.settings)?;
    let credentials = Credentials::new(stored.settings.access_key, stored.secret);
    let name = format!("shimmer-transcription/{}.wav", uuid::Uuid::new_v4());
    let expiry = Duration::from_secs(4 * 60 * 60);
    // Scale the total upload timeout with file size (about 256 KiB/s floor)
    // instead of making long recordings fail at a fixed 90 seconds.
    let upload_timeout = Duration::from_secs(
        90.max((audio.len() as u64).div_ceil(256 * 1024)).min(3 * 60 * 60),
    );
    let client = Client::builder().timeout(upload_timeout).connect_timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .build().map_err(|_| "上传临时文件失败：无法初始化录音暂存连接")?;
    let temporary = TemporaryAudio {
        client,
        url: bucket.get_object(Some(&credentials), &name).sign(expiry),
        delete_url: bucket.delete_object(Some(&credentials), &name).sign(expiry),
    };
    let response = temporary.client.put(bucket.put_object(Some(&credentials), &name).sign(expiry))
        .header("Content-Type", "audio/wav").body(audio).send().await;
    match response {
        Ok(response) if response.status().is_success() => Ok(temporary),
        Ok(response) => {
            let status = response.status().as_u16();
            let body = response.text().await.unwrap_or_default();
            let detail = tos_detail(status, &body);
            let (mut cleaned, _) = temporary.clear_ref().await;
            if cleaned {
                tokio::time::sleep(Duration::from_secs(2)).await;
                cleaned = temporary.clear_ref().await.0;
            }
            let cleanup = if cleaned { String::new() } else { "；清理临时文件也失败：无法确认私有桶中的临时文件已删除，请检查删除权限".into() };
            Err(format!("上传临时文件失败（{detail}），请检查存储桶和读写权限{cleanup}"))
        }
        Err(_) => {
            let (mut cleaned, _) = temporary.clear_ref().await;
            if cleaned {
                tokio::time::sleep(Duration::from_secs(2)).await;
                cleaned = temporary.clear_ref().await.0;
            }
            let cleanup = if cleaned { "" } else { "；清理临时文件也失败：无法确认私有桶中的临时文件已删除，请检查删除权限" };
            Err(format!("上传临时文件失败：无法连接录音暂存服务，请检查网络和对象存储地址{cleanup}"))
        }
    }
}
