use crate::folder_data::check_main;
use reqwest::{header::LAST_MODIFIED, redirect, Client, Url};
use serde::Serialize;
use std::{sync::OnceLock, time::Duration};

const MAX_BYTES: usize = 4 * 1024 * 1024;
const BBC_FEED_URL: &str =
    "https://shimmer-audio-1.tos-cn-beijing.volces.com/news/bbc/zhongwen.xml";
const SOURCE_DOMAINS: &[&str] = &[
    "aihot.news",
    "github.com",
    "api.github.com",
    "gov.cn",
    "stats.gov.cn",
    "federalreserve.gov",
    "fiscaldata.treasury.gov",
    "chinamoney.com.cn",
    "dezeen.com",
    "volcengine.com",
    "tencent.com",
    "aliyun.com",
    "deepseek.com",
    "bigmodel.cn",
    "kimi.com",
    "moonshot.cn",
    "stepfun.com",
    "minimax.io",
    "minimaxi.com",
    "mimo.xiaomi.com",
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewsSource {
    url: String,
    body: String,
    rss_only: bool,
    last_modified: Option<String>,
}

fn secure_host(url: &Url) -> Option<&str> {
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return None;
    }
    url.domain()
}

fn direct_source(url: &Url) -> bool {
    secure_host(url).is_some_and(|host| {
        SOURCE_DOMAINS.iter().any(|domain| {
            host == *domain
                || host
                    .strip_suffix(domain)
                    .is_some_and(|prefix| prefix.ends_with('.'))
        })
    })
}

fn bbc_tos_feed(url: &Url) -> bool {
    secure_host(url).is_some_and(|host| {
        host.ends_with(".tos-cn-beijing.volces.com") && url.path() == "/news/bbc/zhongwen.xml"
    })
}

fn direct_client() -> Result<&'static Client, String> {
    static CLIENT: OnceLock<Result<Client, reqwest::Error>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            client_builder()
                .redirect(redirect::Policy::custom(|attempt| {
                    if attempt.previous().len() < 5 && direct_source(attempt.url()) {
                        attempt.follow()
                    } else {
                        attempt.stop()
                    }
                }))
                .build()
        })
        .as_ref()
        .map_err(|_| "无法初始化新闻请求".into())
}

fn client_builder() -> reqwest::ClientBuilder {
    Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(12))
        .user_agent("Shimmer News (desktop RSS reader)")
}

fn configured_source(name: &str) -> Option<String> {
    match name {
        "aihot" => std::env::var("SHIMMER_AIHOT_FEED_URL")
            .ok()
            .or(option_env!("SHIMMER_AIHOT_FEED_URL").map(str::to_owned))
            .filter(|value| !value.trim().is_empty())
            .or(Some("https://aihot.news/feed.xml".into())),
        "bbc" => std::env::var("SHIMMER_BBC_RELAY_URL")
            .ok()
            .or(option_env!("SHIMMER_BBC_RELAY_URL").map(str::to_owned))
            .filter(|value| !value.trim().is_empty())
            .or_else(|| Some(BBC_FEED_URL.into())),
        _ => None,
    }
}

#[tauri::command]
pub async fn read_news_source(
    window: tauri::WebviewWindow,
    address: String,
    source: Option<String>,
) -> Result<NewsSource, String> {
    check_main(&window)?;
    let configured = source.as_deref();
    let raw_address = address;
    let address = match configured {
        Some(name) => configured_source(name).ok_or("来源暂不可用")?,
        None => raw_address.clone(),
    };
    let mut url = Url::parse(&address).map_err(|_| "来源暂不可用")?;
    let host = secure_host(&url).ok_or("来源暂不可用")?;
    let rss_only = configured == Some("bbc") && bbc_tos_feed(&url);
    let relay_client;
    let client = if configured == Some("bbc") {
        if host == "localhost"
            || host.ends_with(".bbc.com")
            || host.ends_with(".bbc.co.uk")
            || matches!(host, "bbc.com" | "bbc.co.uk")
        {
            return Err("来源暂不可用".into());
        }
        if !raw_address.is_empty() {
            if rss_only {
                return Err("来源暂不可用".into());
            }
            let article = Url::parse(&raw_address).map_err(|_| "来源暂不可用")?;
            if !matches!(
                secure_host(&article),
                Some("www.bbc.com" | "bbc.com" | "www.bbc.co.uk" | "bbc.co.uk")
            ) || !article.path().starts_with("/zhongwen/")
            {
                return Err("来源暂不可用".into());
            }
            url.query_pairs_mut()
                .append_pair("article", article.as_str());
        }
        relay_client = client_builder()
            .redirect(redirect::Policy::none())
            .build()
            .map_err(|_| "来源暂不可用")?;
        &relay_client
    } else {
        if !direct_source(&url) {
            return Err("来源暂不可用".into());
        }
        direct_client()?
    };
    let mut response = client.get(url).send().await.map_err(|_| "来源暂不可用")?;
    if !response.status().is_success()
        || response
            .content_length()
            .is_some_and(|len| len > MAX_BYTES as u64)
    {
        return Err("来源暂不可用".into());
    }
    let last_modified = response
        .headers()
        .get(LAST_MODIFIED)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let url = response.url().to_string();
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "来源暂不可用")? {
        if bytes.len() + chunk.len() > MAX_BYTES {
            return Err("来源暂不可用".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let body = String::from_utf8(bytes).map_err(|_| "来源暂不可用")?;
    Ok(NewsSource {
        url,
        body,
        rss_only,
        last_modified,
    })
}
