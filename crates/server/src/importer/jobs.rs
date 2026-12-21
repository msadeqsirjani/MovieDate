use crate::{ApiError, ApiResult, App, auth};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Serialize;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct Job {
    pub(super) id: String,
    pub(super) owner: String,
    pub(super) title: String,
    pub(super) source: String,
    pub(super) stage: String,
    pub(super) received: i64,
    pub(super) total: Option<i64>,
    pub(super) error: Option<String>,
    pub(super) media_id: Option<String>,
    pub(super) created_at: i64,
    pub(super) resumable: bool,
    pub(super) fingerprint: Option<String>,
}

pub(super) async fn job(app: &App, owner: &str, id: &str) -> ApiResult<Job> {
    sqlx::query_as("SELECT * FROM jobs WHERE id=? AND owner=?")
        .bind(id)
        .bind(owner)
        .fetch_optional(&app.db)
        .await?
        .ok_or_else(ApiError::missing)
}
pub async fn list(State(app): State<App>, headers: HeaderMap) -> ApiResult<Json<Vec<Job>>> {
    let user = auth::user(&app, &headers).await?;
    Ok(Json(
        sqlx::query_as("SELECT * FROM jobs WHERE owner=? AND (stage!='ready' OR media_id IS NOT NULL) ORDER BY created_at DESC LIMIT 30")
            .bind(user.id)
            .fetch_all(&app.db)
            .await?,
    ))
}
pub async fn get_job(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<Json<Job>> {
    let user = auth::user(&app, &headers).await?;
    Ok(Json(job(&app, &user.id, &id).await?))
}

pub(crate) async fn remaining(app: &App, owner: &str) -> anyhow::Result<u64> {
    let used: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(original_bytes+playable_bytes+caption_bytes+extra_bytes),0) FROM media WHERE owner=?",
    )
    .bind(owner)
    .fetch_one(&app.db)
    .await?;
    Ok(app.quota_bytes.saturating_sub(used as u64))
}
pub(super) async fn enqueue(
    app: &App,
    owner: &str,
    title: String,
    source: String,
    total: Option<u64>,
    resumable: bool,
    fingerprint: Option<String>,
) -> ApiResult<(Job, CancellationToken)> {
    let title = title.trim();
    if fingerprint.as_ref().is_some_and(|value| value.len() > 100) {
        return Err(ApiError::bad("Invalid file fingerprint."));
    }
    if title.is_empty() || title.chars().count() > 200 || title.chars().any(char::is_control) {
        return Err(ApiError::bad("Give the movie a title of 1–200 characters."));
    }
    let _guard = app.import_lock.lock().await;
    let available = remaining(app, owner)
        .await
        .map_err(ApiError::internal)?
        .min(app.max_bytes);
    if available == 0 || total.is_some_and(|size| size == 0 || size > available) {
        return Err(ApiError(
            StatusCode::PAYLOAD_TOO_LARGE,
            "The file exceeds your storage or import limit.".into(),
        ));
    }
    let active: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM jobs WHERE owner=? AND stage IN ('queued','receiving','probing','preparing')")
        .bind(owner).fetch_one(&app.db).await?;
    if active > 0 {
        return Err(ApiError::conflict(
            "Finish or cancel your current import first.",
        ));
    }
    let queued: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM jobs WHERE stage IN ('queued','receiving','probing','preparing')",
    )
    .fetch_one(&app.db)
    .await?;
    if queued >= 16 {
        return Err(ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "Import queue is full. Try again in a moment.".into(),
        ));
    }
    let id = Uuid::new_v4().to_string();
    let token = CancellationToken::new();
    sqlx::query("INSERT INTO jobs(id,owner,title,source,stage,total,resumable,fingerprint) VALUES(?,?,?,?,'queued',?,?,?)")
        .bind(&id)
        .bind(owner)
        .bind(title)
        .bind(source)
        .bind(total.map(|v| v as i64))
        .bind(resumable)
        .bind(fingerprint)
        .execute(&app.db)
        .await?;
    app.cancellations
        .lock()
        .await
        .insert(id.clone(), token.clone());
    Ok((job(app, owner, &id).await?, token))
}
pub async fn cancel(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<Json<Job>> {
    let user = auth::user(&app, &headers).await?;
    let _guard = app.import_lock.lock().await;
    let current = job(&app, &user.id, &id).await?;
    if matches!(
        current.stage.as_str(),
        "queued" | "receiving" | "probing" | "preparing"
    ) {
        if let Some(token) = app.cancellations.lock().await.get(&id) {
            token.cancel();
        }
        sqlx::query("UPDATE jobs SET stage='cancelled',error=NULL WHERE id=?")
            .bind(&id)
            .execute(&app.db)
            .await?;
        if current.stage == "queued" {
            app.cancellations.lock().await.remove(&id);
        }
    }
    drop(_guard);
    if current.resumable && matches!(current.stage.as_str(), "queued" | "receiving") {
        let _lock = app.resumable_upload.lock().await;
        let _ = tokio::fs::remove_file(super::transfer::temp(&app, &id, "part")).await;
        app.cancellations.lock().await.remove(&id);
    }
    Ok(Json(job(&app, &user.id, &id).await?))
}

/// Remove a finished import from the list. Active imports must be cancelled first.
pub async fn dismiss(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<StatusCode> {
    let user = auth::user(&app, &headers).await?;
    let _guard = app.import_lock.lock().await;
    let removed = sqlx::query(
        "DELETE FROM jobs WHERE id=? AND owner=? AND stage IN ('failed','cancelled','ready')",
    )
    .bind(&id)
    .bind(&user.id)
    .execute(&app.db)
    .await?;
    if removed.rows_affected() == 0 {
        job(&app, &user.id, &id).await?;
        return Err(ApiError::conflict("Cancel the import before removing it."));
    }
    Ok(StatusCode::NO_CONTENT)
}
