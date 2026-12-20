use crate::folder_data::check_main;
use reqwest::{header, Client, Method, Response, StatusCode};
use serde::Serialize;
use std::time::Duration;

type Result<T> = std::result::Result<T, String>;
const ROOT: &str = "https://dav.jianguoyun.com/dav/";
const DIRECTORY: &str = "https://dav.jianguoyun.com/dav/Shimmer-Sync/";
const PHONE_SYNC_SPACE: &str = "phone-sync";
const LIMIT: usize = 96 * 1024 * 1024;

fn client() -> Result<Client> {
    Client::builder().redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(10)).timeout(Duration::from_secs(90))
        .build().map_err(|_| "无法初始化坚果云连接".into())
}

fn sync_url(space: &str) -> Result<String> {
    if space.is_empty() || space.len() > 48 || !space.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') {
        return Err("同步空间名称仅支持小写英文字母、数字和连字符，最多 48 字符".into());
    }
    Ok(format!("{DIRECTORY}{space}.json"))
}

fn network(error: reqwest::Error) -> String {
    if error.is_timeout() { "连接坚果云超时，请稍后重试".into() }
    else { "无法连接坚果云，请检查网络后重试".into() }
}

fn status_error(status: StatusCode) -> String {
    match status.as_u16() {
        401 => "坚果云拒绝登录，请检查账号和应用密码".into(),
        403 => "坚果云拒绝访问，请检查应用授权和目录权限".into(),
        412 | 409 | 423 => "云端文件已被其他设备更新或暂不可写，请重新同步".into(),
        429 => "坚果云请求过于频繁，请稍后重试".into(),
        507 => "坚果云剩余空间不足".into(),
        code => format!("坚果云请求失败（HTTP {code}）"),
    }
}

#[cfg(windows)]
fn credential(scope: &str) -> Result<keyring::Entry> {
    let id = uuid::Uuid::parse_str(scope).map_err(|_| "闪念账号 ID 无效")?;
    keyring::Entry::new(crate::credential_service(), &format!("nutstore:{id}"))
        .map_err(|_| "无法访问 Windows 凭据管理器".into())
}

fn checked_account(account: &str) -> Result<&str> {
    if account.is_empty() || account.len() > 256 || account.bytes().any(|b| b.is_ascii_control() || b == b':') {
        return Err("请填写有效的坚果云账号".into());
    }
    Ok(account)
}

fn stored_secret(scope: &str, account: &str) -> Result<String> {
    #[cfg(windows)]
    {
        let value = credential(scope)?.get_password().map_err(|_| "请先连接坚果云")?;
        let (owner, password) = value.split_once('\n').ok_or("请重新连接坚果云")?;
        if owner != account { return Err("坚果云账号已变更，请重新连接".into()); }
        Ok(password.to_owned())
    }
    #[cfg(not(windows))]
    { let _ = (scope, account); Err("请使用 Windows 版连接坚果云".into()) }
}

#[tauri::command]
pub fn has_nutstore_connection(window: tauri::WebviewWindow, scope: String, account: String) -> Result<bool> {
    check_main(&window)?;
    Ok(stored_secret(&scope, &account).is_ok())
}

#[tauri::command]
pub fn disconnect_nutstore(window: tauri::WebviewWindow, scope: String) -> Result<()> {
    check_main(&window)?;
    #[cfg(windows)]
    {
        match credential(&scope)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err("无法移除本机的坚果云凭据".into()),
        }
    }
    #[cfg(not(windows))]
    { let _ = scope; Ok(()) }
}

#[derive(Serialize)]
pub struct RemoteFile {
    body: Option<String>,
    etag: Option<String>,
}

fn strong_etag(value: &str) -> Option<String> {
    let token = value.trim();
    let content = token.strip_prefix('"')?.strip_suffix('"')?;
    (content.bytes().all(|b| b == 0x21 || (0x23..=0x7e).contains(&b))).then(|| token.to_owned())
}

fn sync_etag(value: &str) -> Option<String> {
    let token = value.trim();
    // Nutstore's GET also returns bare tags. Its If-Match implementation
    // compares them verbatim and rejects the quoted spelling of the same tag.
    if !token.is_empty() && token.len() <= 256 &&
        token.bytes().all(|b| b.is_ascii_alphanumeric() || b"._:+/=~-".contains(&b)) {
        return Some(token.to_owned());
    }
    strong_etag(token)
}

async fn read_remote(mut response: Response) -> Result<RemoteFile> {
    if response.status() == StatusCode::NOT_FOUND {
        return Ok(RemoteFile { body: None, etag: None });
    }
    if response.status() != StatusCode::OK { return Err(status_error(response.status())); }
    let etag = response.headers().get(header::ETAG).and_then(|value| value.to_str().ok())
        .and_then(sync_etag);
    if response.content_length().is_some_and(|size| size > LIMIT as u64) {
        return Err("云端同步文件超过 96 MB".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(network)? {
        if bytes.len() + chunk.len() > LIMIT { return Err("云端同步文件超过 96 MB".into()); }
        bytes.extend_from_slice(&chunk);
    }
    let content = String::from_utf8(bytes).map_err(|_| "云端同步文件格式无效")?;
    Ok(RemoteFile { body: Some(content), etag })
}

#[derive(Clone, Copy)]
enum VersionSource { Head, Property }

fn property_etag(xml: &str) -> Option<String> {
    let document = roxmltree::Document::parse(xml).ok()?;
    let root = document.root_element();
    if !root.has_tag_name(("DAV:", "multistatus")) { return None; }
    let mut responses = root.children().filter(|node| node.has_tag_name(("DAV:", "response")));
    let response = responses.next()?;
    if responses.next().is_some() { return None; }
    response.children().filter(|node| node.has_tag_name(("DAV:", "propstat")))
        .find_map(|status_block| {
            let status = status_block.children().find(|node| node.has_tag_name(("DAV:", "status")))?.text()?;
            if status.split_whitespace().nth(1) != Some("200") { return None; }
            let properties = status_block.children().find(|node| node.has_tag_name(("DAV:", "prop")))?;
            let field = properties.children().find(|node| node.has_tag_name(("DAV:", "getetag")))?;
            strong_etag(field.text()?)
        })
}

async fn metadata_etag(http: &Client, url: &str, account: &str, password: &str, source: VersionSource) -> Result<Option<String>> {
    let request = match source {
        VersionSource::Head => http.head(url),
        VersionSource::Property => http.request(Method::from_bytes(b"PROPFIND").expect("valid method"), url)
            .header("Depth", "0").header(header::CONTENT_TYPE, "application/xml; charset=utf-8")
            .body(r#"<d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>"#),
    };
    let mut response = request.basic_auth(account, Some(password)).header(header::CACHE_CONTROL, "no-cache")
        .send().await.map_err(network)?;
    match source {
        VersionSource::Head if response.status() == StatusCode::OK => Ok(response.headers().get(header::ETAG)
            .and_then(|value| value.to_str().ok()).and_then(strong_etag)),
        VersionSource::Property if response.status() == StatusCode::MULTI_STATUS => {
            let mut body = Vec::new();
            while let Some(chunk) = response.chunk().await.map_err(network)? {
                if body.len() + chunk.len() > 128 * 1024 { return Ok(None); }
                body.extend_from_slice(&chunk);
            }
            Ok(std::str::from_utf8(&body).ok().and_then(property_etag))
        }
        _ => Ok(None),
    }
}

async fn get_remote(http: &Client, url: &str, account: &str, password: &str) -> Result<RemoteFile> {
    read_remote(http.get(url).basic_auth(account, Some(password)).header(header::CACHE_CONTROL, "no-cache")
        .send().await.map_err(network)?).await
}

async fn read_versioned(http: &Client, url: &str, account: &str, password: &str) -> Result<RemoteFile> {
    let initial = get_remote(http, url, account, password).await?;
    if initial.body.is_none() || initial.etag.is_some() { return Ok(initial); }
    for source in [VersionSource::Head, VersionSource::Property] {
        let Some(before) = metadata_etag(http, url, account, password, source).await? else { continue; };
        // A separate metadata read may see a different revision. Only pair it
        // with a fresh body bracketed by two matching strong version tags.
        let mut fresh = get_remote(http, url, account, password).await?;
        if fresh.etag.is_some() { return Ok(fresh); }
        let after = metadata_etag(http, url, account, password, source).await?;
        if fresh.body.is_none() || after.as_deref() != Some(before.as_str()) {
            return Err("读取期间云端同步文件已变更，请重新同步".into());
        }
        fresh.etag = Some(before);
        return Ok(fresh);
    }
    Ok(initial)
}

#[tauri::command]
pub async fn connect_nutstore(window: tauri::WebviewWindow, scope: String, account: String, password: String, space: String) -> Result<RemoteFile> {
    check_main(&window)?;
    let account = checked_account(&account)?;
    let url = sync_url(&space)?;
    let password = password.trim();
    if password.is_empty() { return Err("请填写应用密码".into()); }
    let http = client()?;
    let response = http.request(Method::from_bytes(b"PROPFIND").expect("valid method"), ROOT)
        .header("Depth", "0").basic_auth(account, Some(password)).send().await.map_err(network)?;
    if !response.status().is_success() { return Err(status_error(response.status())); }
    let remote = read_versioned(&http, &url, account, password).await?;
    #[cfg(windows)]
    credential(&scope)?.set_password(&format!("{account}\n{password}"))
        .map_err(|_| "无法保存到 Windows 凭据管理器".to_owned())?;
    #[cfg(not(windows))]
    let _ = scope;
    Ok(remote)
}

#[tauri::command]
pub async fn read_nutstore(window: tauri::WebviewWindow, scope: String, account: String, space: String) -> Result<RemoteFile> {
    check_main(&window)?;
    let password = stored_secret(&scope, &account)?;
    read_versioned(&client()?, &sync_url(&space)?, &account, &password).await
}

async fn put_file(http: &Client, url: &str, account: &str, password: &str, body: String,
    version: Option<&str>) -> Result<StatusCode> {
    let mut request = http.put(url).basic_auth(account, Some(password))
        .header(header::CONTENT_TYPE, "application/json; charset=utf-8");
    if let Some(tag) = version { request = request.header(header::IF_MATCH, tag); }
    let response = request.body(body).send().await.map_err(network)?;
    Ok(response.status())
}

async fn move_new_file(http: &Client, source: &str, destination: &str, account: &str, password: &str) -> Result<StatusCode> {
    let response = http.request(Method::from_bytes(b"MOVE").expect("valid method"), source)
        .header("Destination", destination).header("Overwrite", "F")
        .basic_auth(account, Some(password)).send().await.map_err(network)?;
    Ok(response.status())
}

async fn delete_temporary(http: &Client, url: &str, account: &str, password: &str) {
    let _ = http.delete(url).basic_auth(account, Some(password)).send().await;
}

async fn create_sync_file(http: &Client, directory: &str, url: &str, account: &str, password: &str, body: String) -> Result<()> {
    let mkdir = http.request(Method::from_bytes(b"MKCOL").expect("valid method"), directory)
        .basic_auth(account, Some(password)).send().await.map_err(network)?;
    if !mkdir.status().is_success() && mkdir.status() != StatusCode::METHOD_NOT_ALLOWED {
        return Err(status_error(mkdir.status()));
    }

    // If-None-Match can silently overwrite on Nutstore. Test Overwrite: F
    // using disposable files before allowing it to publish an actual snapshot.
    let nonce = uuid::Uuid::new_v4();
    let probe = format!("{directory}shimmer-probe-{nonce}.json");
    let occupied = format!("{directory}shimmer-probe-target-{nonce}.json");
    let check = async {
        let source_content = "{\"check\":1}";
        let target_content = "{\"check\":2}";
        for (path, content) in [(&probe, source_content), (&occupied, target_content)] {
            let status = put_file(http, path, account, password, content.to_owned(), None).await?;
            if !status.is_success() { return Err(status_error(status)); }
        }
        let status = move_new_file(http, &probe, &occupied, account, password).await?;
        if status != StatusCode::PRECONDITION_FAILED ||
            get_remote(http, &occupied, account, password).await?.body.as_deref() != Some(target_content) {
            return Err("坚果云未能验证首次同步的防覆盖保护，已保留本地和现有云端数据。".into());
        }
        Ok(())
    }.await;
    delete_temporary(http, &probe, account, password).await;
    delete_temporary(http, &occupied, account, password).await;
    check?;

    let staged = format!("{directory}shimmer-pending-{nonce}.json");
    let result = async {
        let status = put_file(http, &staged, account, password, body, None).await?;
        if !status.is_success() { return Err(status_error(status)); }
        let status = move_new_file(http, &staged, url, account, password).await?;
        if status == StatusCode::CREATED { Ok(()) } else { Err(status_error(status)) }
    }.await;
    if result.is_err() { delete_temporary(http, &staged, account, password).await; }
    result
}

#[tauri::command]
pub async fn write_nutstore(window: tauri::WebviewWindow, scope: String, account: String, space: String, etag: Option<String>, create: bool, body: String) -> Result<()> {
    check_main(&window)?;
    if body.len() > LIMIT { return Err("同步数据超过 96 MB".into()); }
    let password = stored_secret(&scope, &account)?;
    let http = client()?;
    let url = sync_url(&space)?;
    if create && etag.is_none() {
        return create_sync_file(&http, DIRECTORY, &url, &account, &password, body).await;
    }
    let tag = etag.as_deref().and_then(sync_etag)
        .ok_or("坚果云未返回可安全覆盖的文件版本。两边数据已保留，请勿删除云端同步文件。")?;
    let status = put_file(&http, &url, &account, &password, body, Some(&tag)).await?;
    if status.is_success() { Ok(()) } else { Err(status_error(status)) }
}

async fn put_phone_sync(http: &Client, url: &str, account: &str, password: &str, body: String) -> Result<()> {
    let existing = get_remote(http, url, account, password).await?;
    if let Some(content) = existing.body {
        let file = serde_json::from_str::<serde_json::Value>(&content).ok();
        if !file.is_some_and(|value| value["version"].as_u64() == Some(1) &&
            value["exportedAt"].is_string() && value["notes"].is_array() && value.get("entries").is_none()) {
            return Err("手机同步文件路径已被其他数据占用".into());
        }
    }
    let status = put_file(http, url, account, password, body, existing.etag.as_deref()).await?;
    if status.is_success() { Ok(()) } else { Err(status_error(status)) }
}

#[tauri::command]
pub async fn write_nutstore_phone_sync(window: tauri::WebviewWindow, scope: String, account: String, space: String, body: String) -> Result<()> {
    check_main(&window)?;
    if space == PHONE_SYNC_SPACE { return Err("手机同步文件路径已被主同步占用".into()); }
    if body.len() > LIMIT { return Err("手机同步数据超过 96 MB".into()); }
    let password = stored_secret(&scope, &account)?;
    let http = client()?;
    let url = sync_url(PHONE_SYNC_SPACE)?;
    tokio::time::timeout(Duration::from_secs(10), put_phone_sync(&http, &url, &account, &password, body))
        .await.map_err(|_| "手机同步连接坚果云超时".to_owned())?
}

fn recording_location(space: &str, key: &str) -> Result<(String, String)> {
    sync_url(space)?;
    if !crate::recordings::valid_audio_key(key) {
        return Err("云端录音标识无效".into());
    }
    let directory = format!("{DIRECTORY}{space}-audio/");
    let url = format!("{directory}{key}.webm");
    Ok((directory, url))
}

#[tauri::command]
pub async fn upload_nutstore_audio(window: tauri::WebviewWindow, scope: String, account: String, space: String,
    folder: String, id: String, key: String) -> Result<()> {
    check_main(&window)?;
    let (directory, url) = recording_location(&space, &key)?;
    let password = stored_secret(&scope, &account)?;
    let http = client()?;
    for collection in [DIRECTORY, directory.as_str()] {
        let response = http.request(Method::from_bytes(b"MKCOL").expect("valid method"), collection)
            .basic_auth(&account, Some(&password)).send().await.map_err(network)?;
        if !response.status().is_success() && response.status() != StatusCode::METHOD_NOT_ALLOWED {
            return Err(status_error(response.status()));
        }
    }
    let bytes = crate::recordings::audio_for_sync(folder, id, key).await?;
    let response = http.put(&url).basic_auth(&account, Some(&password)).header(header::IF_NONE_MATCH, "*")
        .header(header::CONTENT_TYPE, "audio/webm").body(bytes).send().await.map_err(network)?;
    if response.status().is_success() || response.status() == StatusCode::PRECONDITION_FAILED { Ok(()) }
    else { Err(status_error(response.status())) }
}

#[tauri::command]
pub async fn download_nutstore_audio(window: tauri::WebviewWindow, scope: String, account: String, space: String,
    folder: String, id: String, key: String) -> Result<()> {
    check_main(&window)?;
    let (_, url) = recording_location(&space, &key)?;
    let password = stored_secret(&scope, &account)?;
    let mut response = client()?.get(url).basic_auth(&account, Some(&password)).send().await.map_err(network)?;
    if response.status() != StatusCode::OK { return Err(status_error(response.status())); }
    if response.content_length().is_some_and(|size| size > LIMIT as u64) {
        return Err("单条录音超过 96 MB 同步上限".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(network)? {
        if bytes.len() + chunk.len() > LIMIT { return Err("单条录音超过 96 MB 同步上限".into()); }
        bytes.extend_from_slice(&chunk);
    }
    crate::recordings::stage_sync_audio(folder, id, key, bytes).await
}

#[tauri::command]
pub async fn remove_nutstore_audio(window: tauri::WebviewWindow, scope: String, account: String, space: String,
    key: String) -> Result<()> {
    check_main(&window)?;
    let (_, url) = recording_location(&space, &key)?;
    let password = stored_secret(&scope, &account)?;
    let http = client()?;
    let file = read_remote(http.get(sync_url(&space)?).basic_auth(&account, Some(&password))
        .send().await.map_err(network)?).await?;
    let manifest: serde_json::Value = serde_json::from_str(file.body.as_deref().ok_or("同步文件不可用")?)
        .map_err(|_| "同步文件无法读取")?;
    let entries = manifest.get("recordings").and_then(|value| value.as_object()).ok_or("录音同步状态不可用")?;
    if entries.values().any(|value| value.get("audio").and_then(|value| value.as_str()) == Some(&key)
        && value.get("removedAt").is_none()) {
        return Err("录音仍被云端记录使用，暂不清理".into());
    }
    let response = http.delete(url).basic_auth(&account, Some(&password)).send().await.map_err(network)?;
    if response.status().is_success() || response.status() == StatusCode::NOT_FOUND { Ok(()) }
    else { Err(status_error(response.status())) }
}
