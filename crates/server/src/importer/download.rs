use super::{
    jobs::{Job, enqueue, remaining},
    prepare::prepare,
    transfer::{cancellable, claim, finish, receive, worker},
    url::{fetch, public_addresses, validate_url},
};
use crate::{ApiError, ApiResult, App, auth};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
};
use reqwest::Url;
use serde::Deserialize;
use std::time::Duration;
use tokio_util::sync::CancellationToken;

#[derive(Deserialize)]
pub struct ImportRequest {
    url: String,
    title: Option<String>,
}
pub async fn create_import(
    State(app): State<App>,
    headers: HeaderMap,
    Json(body): Json<ImportRequest>,
) -> ApiResult<impl IntoResponse> {
    let user = auth::user(&app, &headers).await?;
    let url = Url::parse(&body.url)
        .map_err(|_| ApiError::bad("Enter a valid HTTP or HTTPS media URL."))?;
    validate_url(&url).map_err(|_| {
        ApiError::bad("Use an HTTP or HTTPS URL without credentials on a public server.")
    })?;
    let custom_title = body.title.as_ref().is_some_and(|v| !v.trim().is_empty());
    let title = body
        .title
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| {
            url.path_segments()
                .and_then(|mut segments| segments.next_back())
                .filter(|v| !v.is_empty())
                .unwrap_or("Imported movie")
                .chars()
                .take(200)
                .collect()
        });
    let source = format!("URL from {}", url.host_str().unwrap_or("remote server"));
    let (record, token) = enqueue(&app, &user.id, title, source, None, false, None).await?;
    let queued = record.clone();
    tokio::spawn(async move {
        let result = import_url(&app, &queued, &token, url, custom_title).await;
        finish(&app, &queued, &token, result).await;
    });
    Ok((StatusCode::ACCEPTED, Json(record)))
}

async fn import_url(
    app: &App,
    job: &Job,
    token: &CancellationToken,
    url: Url,
    custom_title: bool,
) -> anyhow::Result<()> {
    let _permit = worker(app, token).await?;
    let mut job = job.clone();
    let (bytes, hash) = cancellable(token, Duration::from_secs(7200), async {
        claim(app, &job.id).await?;
        let response = fetch(url.clone()).await?;
        let max = remaining(app, &job.owner).await?.min(app.max_bytes);
        if !is_web_page(&response) {
            let total = response.content_length();
            return receive(app, &job, token, response.bytes_stream(), max, total).await;
        }
        // A web page such as a YouTube watch page: let yt-dlp find the video.
        drop(response);
        public_addresses(&url).await?;
        let (bytes, hash, title) = super::page::download(app, &job, token, &url, max).await?;
        if let Some(title) = title.filter(|_| !custom_title) {
            sqlx::query("UPDATE jobs SET title=? WHERE id=?")
                .bind(&title)
                .bind(&job.id)
                .execute(&app.db)
                .await?;
            job.title = title;
        }
        Ok((bytes, hash))
    })
    .await?;
    prepare(app, &job, token, bytes, hash).await
}

fn is_web_page(response: &reqwest::Response) -> bool {
    response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| {
            let value = value.to_ascii_lowercase();
            value.starts_with("text/html") || value.starts_with("application/xhtml")
        })
}
