//! Native HTTPS bridge for the Windows mobile-sync test edition.
//!
//! The Tauri webview origin (`tauri.localhost`) is not a CloudBase web
//! security domain, and adding it would require leaving the free trial plan.
//! The CloudBase JS SDK therefore runs with a custom adapter whose requests
//! land here and are sent with reqwest instead of the webview `fetch`.
//!
//! This is deliberately not a general proxy: only the fixed test
//! environment gateway, a fixed set of auth/function paths, a fixed set of
//! headers and bounded bodies are allowed. No server API key exists on the
//! client; requests carry only the signed-in user's own SDK credentials, so
//! the cloud function's per-account isolation is unchanged. Credentials and
//! bodies are never logged or echoed in errors.

use std::collections::BTreeMap;
use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::{Method, Url};
use serde::{Deserialize, Serialize};

use crate::folder_data;

const TEST_ENV: &str = "shimmer-sync-test-d9dcpb8d04aab9";
const GATEWAY_HOST: &str = "shimmer-sync-test-d9dcpb8d04aab9.api.tcloudbasegateway.com";
const MAX_REQUEST_BYTES: usize = 1024 * 1024;
const MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024;
const MAX_HEADER_VALUE_BYTES: usize = 8 * 1024;

/// (method, path) pairs the SDK needs for email/password sign-in, session
/// refresh, sign-out, the current-user lookup and the one sync function.
/// Captcha endpoints are included because the SDK may ask for a captcha
/// during sign-in; they stay on the same gateway and auth prefix.
const ALLOWED_ROUTES: &[(&str, &str)] = &[
    ("POST", "/auth/v1/signin"),
    ("POST", "/auth/v1/token"),
    ("POST", "/auth/v1/revoke"),
    ("POST", "/auth/v1/user/signout"),
    ("GET", "/auth/v1/user/me"),
    ("POST", "/auth/v1/captcha/data"),
    ("POST", "/auth/v1/captcha/data/verify"),
    ("POST", "/auth/v1/captcha/init"),
    ("POST", "/auth/v1/verification"),
    ("POST", "/auth/v1/verification/verify"),
    ("POST", "/auth/v1/signup"),
    ("PUT", "/auth/v1/user"),
    ("PATCH", "/auth/v1/user"),
    ("POST", "/v1/functions/shimmer-mobile-library"),
];

const ALLOWED_HEADERS: &[&str] = &[
    "accept",
    "accept-language",
    "authorization",
    "content-type",
    "x-device-id",
    "x-request-id",
    "x-sdk-version",
    "x-seqid",
    "x-tcb-region",
    "x-tcb-trace",
];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeHeader {
    name: String,
    value: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeRequest {
    method: String,
    url: String,
    #[serde(default)]
    headers: Vec<NativeHeader>,
    body: Option<String>,
    timeout_ms: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeResponse {
    status_code: u16,
    headers: Vec<NativeHeaderOut>,
    body: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeHeaderOut {
    name: String,
    value: String,
}

struct ValidatedRequest {
    method: Method,
    url: Url,
    headers: HeaderMap,
    body: Option<String>,
    timeout: Duration,
}

fn validate(request: NativeRequest) -> Result<ValidatedRequest, String> {
    let method = request.method.trim().to_ascii_uppercase();
    let url = Url::parse(request.url.trim()).map_err(|_| "同步请求地址无效".to_string())?;

    if url.scheme() != "https"
        || url.host_str() != Some(GATEWAY_HOST)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some_and(|port| port != 443)
        || url.fragment().is_some()
    {
        return Err("同步请求地址不在允许范围内".into());
    }
    if !ALLOWED_ROUTES
        .iter()
        .any(|(allowed_method, path)| *allowed_method == method && *path == url.path())
    {
        return Err("同步请求不在允许范围内".into());
    }

    // The SDK appends `client_id=<env>` to unauthenticated auth calls and a
    // `captcha_token` when retrying after a captcha. Nothing else may ride
    // along in the query string (in particular no access token in the URL).
    for (key, value) in url.query_pairs() {
        let ok = match key.as_ref() {
            "client_id" => value.as_ref() == TEST_ENV,
            "captcha_token" => {
                !value.is_empty()
                    && value.len() <= 4096
                    && value.chars().all(|ch| !ch.is_control() && !ch.is_whitespace())
            }
            _ => false,
        };
        if !ok {
            return Err("同步请求参数不在允许范围内".into());
        }
    }

    if request.headers.len() > ALLOWED_HEADERS.len() {
        return Err("同步请求头不在允许范围内".into());
    }
    let mut headers = HeaderMap::new();
    for header in &request.headers {
        let name = header.name.trim().to_ascii_lowercase();
        if !ALLOWED_HEADERS.contains(&name.as_str())
            || header.value.len() > MAX_HEADER_VALUE_BYTES
            || header.value.chars().any(|ch| ch.is_control())
        {
            return Err("同步请求头不在允许范围内".into());
        }
        let header_name =
            HeaderName::from_bytes(name.as_bytes()).map_err(|_| "同步请求头无效".to_string())?;
        let header_value =
            HeaderValue::from_str(&header.value).map_err(|_| "同步请求头无效".to_string())?;
        headers.insert(header_name, header_value);
    }

    if let Some(body) = &request.body {
        if body.len() > MAX_REQUEST_BYTES {
            return Err("同步内容超过大小上限".into());
        }
    }
    if method == "GET" && request.body.as_deref().is_some_and(|body| !body.is_empty()) {
        return Err("同步请求不在允许范围内".into());
    }

    let timeout_ms = request.timeout_ms.unwrap_or(8000).clamp(1000, 15000);
    Ok(ValidatedRequest {
        method: Method::from_bytes(method.as_bytes())
            .map_err(|_| "同步请求方法无效".to_string())?,
        url,
        headers,
        body: request.body,
        timeout: Duration::from_millis(timeout_ms),
    })
}

fn network_error(error: &reqwest::Error) -> String {
    if error.is_timeout() {
        "连接同步服务超时，请稍后重试".into()
    } else if error.is_connect() {
        "无法连接同步服务，请检查网络后重试".into()
    } else {
        "同步服务连接中断，请稍后重试".into()
    }
}

#[tauri::command]
pub async fn cloudbase_native_request(
    window: tauri::WebviewWindow,
    request: NativeRequest,
) -> Result<NativeResponse, String> {
    folder_data::check_main(&window)?;
    let validated = validate(request)?;

    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .timeout(validated.timeout)
        .user_agent("ShimmerSyncTest/0.1")
        .build()
        .map_err(|_| "同步服务初始化失败".to_string())?;

    let mut builder = client
        .request(validated.method, validated.url)
        .headers(validated.headers);
    if let Some(body) = validated.body {
        if !body.is_empty() {
            builder = builder.body(body);
        }
    }

    // Every HTTP status is returned to the SDK, which owns auth/function
    // error semantics; only transport failures become command errors.
    let mut response = builder.send().await.map_err(|error| network_error(&error))?;
    let status_code = response.status().as_u16();

    let mut headers = BTreeMap::new();
    for name in ["content-type", "x-request-id", "x-tcb-trace"] {
        if let Some(value) = response.headers().get(name) {
            if let Ok(value) = value.to_str() {
                headers.insert(name.to_string(), value.to_string());
            }
        }
    }

    if response
        .content_length()
        .is_some_and(|size| size > MAX_RESPONSE_BYTES as u64)
    {
        return Err("同步服务返回内容超过大小上限".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|error| network_error(&error))? {
        if bytes.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return Err("同步服务返回内容超过大小上限".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let body = String::from_utf8(bytes).map_err(|_| "同步服务返回内容无法识别".to_string())?;

    Ok(NativeResponse {
        status_code,
        headers: headers
            .into_iter()
            .map(|(name, value)| NativeHeaderOut { name, value })
            .collect(),
        body,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(method: &str, url: &str) -> NativeRequest {
        NativeRequest {
            method: method.into(),
            url: url.into(),
            headers: vec![],
            body: None,
            timeout_ms: None,
        }
    }

    #[test]
    fn allows_signin_and_function_routes() {
        assert!(validate(request(
            "POST",
            &format!("https://{GATEWAY_HOST}/auth/v1/signin?client_id={TEST_ENV}")
        ))
        .is_ok());
        assert!(validate(request(
            "POST",
            &format!("https://{GATEWAY_HOST}/v1/functions/shimmer-mobile-library")
        ))
        .is_ok());
        assert!(validate(request(
            "GET",
            &format!("https://{GATEWAY_HOST}/auth/v1/user/me")
        ))
        .is_ok());
    }

    #[test]
    fn rejects_other_hosts_paths_and_methods() {
        assert!(validate(request(
            "POST",
            "https://example.com/auth/v1/signin"
        ))
        .is_err());
        assert!(validate(request(
            "POST",
            &format!("https://{GATEWAY_HOST}/v1/functions/other-function")
        ))
        .is_err());
        assert!(validate(request(
            "GET",
            &format!("https://{GATEWAY_HOST}/auth/v1/signin")
        ))
        .is_err());
        assert!(validate(request(
            "POST",
            &format!("http://{GATEWAY_HOST}/auth/v1/signin")
        ))
        .is_err());
    }

    #[test]
    fn rejects_unexpected_query_and_headers() {
        assert!(validate(request(
            "POST",
            &format!("https://{GATEWAY_HOST}/auth/v1/signin?client_id=other-env")
        ))
        .is_err());
        assert!(validate(request(
            "POST",
            &format!("https://{GATEWAY_HOST}/auth/v1/signin?access_token=x")
        ))
        .is_err());
        let mut with_origin = request(
            "POST",
            &format!("https://{GATEWAY_HOST}/auth/v1/signin?client_id={TEST_ENV}"),
        );
        with_origin.headers.push(NativeHeader {
            name: "Origin".into(),
            value: "https://tauri.localhost".into(),
        });
        assert!(validate(with_origin).is_err());
    }
}
