use crate::{ApiError, ApiResult, App, auth, rooms};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Serialize;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct Media {
    pub id: String,
    pub owner: String,
    pub title: String,
    pub source: String,
    pub hash: String,
    pub original_bytes: i64,
    pub playable_bytes: i64,
    pub duration_ms: f64,
    pub codecs: String,
    pub has_captions: bool,
    pub caption_bytes: i64,
    pub extra_bytes: i64,
    pub track_scan_done: bool,
    pub created_at: i64,
}
const ACCESS: &str = "m.owner=? OR EXISTS(SELECT 1 FROM watch_history h JOIN members p ON p.room_id=h.room_id JOIN rooms r ON r.id=h.room_id WHERE h.media_id=m.id AND p.user_id=? AND r.expires_at>unixepoch())";

pub async fn accessible(app: &App, user: &str, id: &str) -> ApiResult<Media> {
    let query = format!("SELECT m.* FROM media m WHERE m.id=? AND ({ACCESS})");
    sqlx::query_as(&query)
        .bind(id)
        .bind(user)
        .bind(user)
        .fetch_optional(&app.db)
        .await?
        .ok_or_else(ApiError::missing)
}

pub async fn find_by_hash(app: &App, user: &str, hash: &str) -> ApiResult<Option<Media>> {
    let query = format!(
        "SELECT m.* FROM media m WHERE m.hash=? AND ({ACCESS}) ORDER BY m.owner=? DESC LIMIT 1"
    );
    Ok(sqlx::query_as(&query)
        .bind(hash)
        .bind(user)
        .bind(user)
        .bind(user)
        .fetch_optional(&app.db)
        .await?)
}

pub async fn list(State(app): State<App>, headers: HeaderMap) -> ApiResult<Json<Vec<Media>>> {
    let user = auth::user(&app, &headers).await?;
    let query = format!("SELECT m.* FROM media m WHERE {ACCESS} ORDER BY m.created_at DESC");
    Ok(Json(
        sqlx::query_as(&query)
            .bind(&user.id)
            .bind(&user.id)
            .fetch_all(&app.db)
            .await?,
    ))
}
pub async fn delete(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<StatusCode> {
    let user = auth::user(&app, &headers).await?;
    let media = accessible(&app, &user.id, &id).await?;
    if media.owner != user.id {
        return Err(ApiError::forbidden());
    }
    // Actors acquire the import lock when changing selection, so clear them before taking it here.
    rooms::clear_media_selections(&app, &user.id, &id).await?;
    let _guard = app.import_lock.lock().await;
    let extra_files = super::tracks::extra_files(&app, &id).await?;
    let mut tx = app.db.begin().await?;
    sqlx::query("DELETE FROM rooms WHERE expires_at<=unixepoch()")
        .execute(&mut *tx)
        .await?;
    let selected: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM rooms WHERE media_id=?)")
        .bind(&id)
        .fetch_one(&mut *tx)
        .await?;
    if selected {
        return Err(ApiError::conflict(
            "The movie was selected again while deleting. Please retry.",
        ));
    }
    sqlx::query("DELETE FROM jobs WHERE media_id=? AND stage='ready'")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM media WHERE id=?")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    for extension in ["original", "mp4", "vtt"] {
        let path = app.data.join("media").join(format!("{id}.{extension}"));
        if let Err(error) = tokio::fs::remove_file(path).await
            && error.kind() != std::io::ErrorKind::NotFound
        {
            tracing::warn!(%error,"media cleanup will be retried on restart");
        }
    }
    for name in super::derived::filenames(&id) {
        let _ = tokio::fs::remove_file(app.data.join("media").join(name)).await;
    }
    for name in extra_files {
        let _ = tokio::fs::remove_file(app.data.join("media").join(name)).await;
    }
    Ok(StatusCode::NO_CONTENT)
}
