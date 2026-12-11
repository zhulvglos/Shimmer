use crate::{folder_data::check_main, model_service};
use reqwest::{Client, Url};
use rusty_s3::{Bucket, Credentials, S3Action, UrlStyle};
use serde::{Deserialize, Serialize};
use std::time::Duration;

type Result<T> = std::result::Result<T, String>;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageSettings {
    endpoint: String,
    bucket: String,
    region: String,
    access_key: String,
    virtual_host: bool,
}

#[derive(Serialize, Deserialize)]
struct StoredStorage { settings: StorageSettings, secret: String }

pub const DOUBAO_UPLOAD_ENABLED: bool = false;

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
    upload_enabled: bool,
}

#[tauri::command]
pub fn read_recording_storage(window: tauri::WebviewWindow, scope: Option<String>) -> Result<StorageState> {
    check_main(&window)?;
    Ok(StorageState {
        settings: storage(scope.as_deref())?.map(|stored| stored.settings),
        upload_enabled: DOUBAO_UPLOAD_ENABLED,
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
    let value = serde_json::to_string(&StoredStorage { settings, secret }).map_err(|_| "无法保存暂存配置")?;
    model_service::set_model_key(window, "asr-storage".into(), value, scope)
}

pub struct TemporaryAudio {
    client: Client,
    pub url: Url,
    delete_url: Url,
}

impl TemporaryAudio {
    pub async fn clear(self) -> bool {
        for _ in 0..2 {
            if self.client.delete(self.delete_url.clone()).send().await.is_ok_and(|response| response.status().is_success()) { return true; }
        }
        false
    }
}

pub async fn upload(audio: Vec<u8>, scope: Option<&str>) -> Result<TemporaryAudio> {
    let stored = storage(scope)?.ok_or("请先在设置 → 转写引擎配置豆包录音暂存")?;
    let bucket = bucket(&stored.settings)?;
    let credentials = Credentials::new(stored.settings.access_key, stored.secret);
    let name = format!("shimmer-transcription/{}.wav", uuid::Uuid::new_v4());
    let expiry = Duration::from_secs(4 * 60 * 60);
    let client = Client::builder().timeout(Duration::from_secs(90)).redirect(reqwest::redirect::Policy::none())
        .build().map_err(|_| "无法初始化录音暂存连接")?;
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
            let code = response.status().as_u16();
            temporary.clear().await;
            Err(format!("暂存上传失败（HTTP {code}），请检查存储桶和读写权限"))
        }
        Err(_) => {
            temporary.clear().await;
            Err("无法连接录音暂存服务，请检查网络和对象存储地址".into())
        }
    }
}
