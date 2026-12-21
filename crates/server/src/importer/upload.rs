use super::{
    jobs::{Job, enqueue, job, remaining},
    prepare::prepare,
    transfer::{cancellable, claim, finish, receive, worker},
};
use crate::{ApiError, ApiResult, App, auth};
use axum::{
    Json,
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
};
use serde::Deserialize;
use std::time::Duration;
use tokio_util::sync::CancellationToken;

#[derive(Deserialize)]
pub struct UploadRequest {
    title: String,
    size: u64,
    #[serde(default)]
    resumable: bool,
    fingerprint: Option<String>,
}
pub async fn create_upload(
    State(app): State<App>,
    headers: HeaderMap,
    Json(body): Json<UploadRequest>,
) -> ApiResult<impl IntoResponse> {
    let user = auth::user(&app, &headers).await?;
    let (job, _) = enqueue(
        &app,
        &user.id,
        body.title,
        "Local file".into(),
        Some(body.size),
        body.resumable,
        body.fingerprint,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(job)))
}

pub async fn upload(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Body,
) -> ApiResult<impl IntoResponse> {
    let user = auth::user(&app, &headers).await?;
    let record = job(&app, &user.id, &id).await?;
    if record.source != "Local file" || record.stage != "queued" || record.resumable {
        return Err(ApiError::conflict(
            "This upload has already started or ended.",
        ));
    }
    let token = app
        .cancellations
        .lock()
        .await
        .get(&id)
        .cloned()
        .ok_or_else(|| ApiError::conflict("Upload is no longer available. Start a new import."))?;
    claim(&app, &id)
        .await
        .map_err(|_| ApiError::conflict("Upload is no longer available."))?;
    // Own the body in a task so interruption can consistently clean the job and temporary files.
    let app_clone = app.clone();
    let record_clone = record.clone();
    let handle = tokio::spawn(async move {
        let result = process_upload(&app_clone, &record_clone, &token, body).await;
        finish(&app_clone, &record_clone, &token, result).await;
    });
    handle.await.map_err(ApiError::internal)?;
    Ok(Json(job(&app, &user.id, &id).await?))
}

async fn process_upload(
    app: &App,
    job: &Job,
    token: &CancellationToken,
    body: Body,
) -> anyhow::Result<()> {
    let _permit = worker(app, token).await?;
    let (bytes, hash) = cancellable(token, Duration::from_secs(7200), async {
        let max = remaining(app, &job.owner).await?.min(app.max_bytes);
        receive(
            app,
            job,
            token,
            body.into_data_stream(),
            max,
            job.total.map(|value| value as u64),
        )
        .await
    })
    .await?;
    prepare(app, job, token, bytes, hash).await
}
