use super::record;
use crate::{ApiError, ApiResult, App, auth};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Serialize, sqlx::FromRow)]
pub(super) struct Bookmark {
    id: String,
    media_id: String,
    title: String,
    label: String,
    position_ms: f64,
}
#[derive(Serialize, sqlx::FromRow)]
pub(super) struct History {
    media_id: String,
    title: String,
    position_ms: f64,
    duration_ms: f64,
    updated_at: i64,
}
#[derive(Deserialize)]
pub struct BookmarkRequest {
    media_id: String,
    label: String,
    position_ms: f64,
}

pub(super) async fn list(app: &App, room: &str) -> ApiResult<Vec<Bookmark>> {
    Ok(sqlx::query_as("SELECT b.id,b.media_id,m.title,b.label,b.position_ms FROM bookmarks b JOIN media m ON m.id=b.media_id JOIN watch_history h ON h.media_id=b.media_id AND h.room_id=b.room_id WHERE b.room_id=? ORDER BY b.created_at DESC,b.id")
        .bind(room).fetch_all(&app.db).await?)
}
pub(super) async fn history(app: &App, room: &str) -> ApiResult<Vec<History>> {
    Ok(sqlx::query_as("SELECT h.media_id,m.title,h.position_ms,m.duration_ms,h.updated_at FROM watch_history h JOIN media m ON m.id=h.media_id WHERE h.room_id=? ORDER BY h.updated_at DESC LIMIT 100")
        .bind(room).fetch_all(&app.db).await?)
}
pub async fn add_bookmark(
    State(app): State<App>,
    headers: HeaderMap,
    Path(room): Path<String>,
    Json(body): Json<BookmarkRequest>,
) -> ApiResult<StatusCode> {
    let user = auth::user(&app, &headers).await?;
    record(&app, &user.id, &room).await?;
    let label = body.label.trim();
    if label.is_empty()
        || label.chars().count() > 80
        || label.chars().any(char::is_control)
        || !body.position_ms.is_finite()
        || body.position_ms < 0.0
    {
        return Err(ApiError::bad(
            "Enter a bookmark name and valid playback position.",
        ));
    }
    let result = sqlx::query("INSERT INTO bookmarks(id,room_id,media_id,label,position_ms) SELECT ?,?,m.id,?,MIN(?,m.duration_ms) FROM media m JOIN watch_history h ON h.media_id=m.id AND h.room_id=? WHERE m.id=? AND (SELECT COUNT(*) FROM bookmarks WHERE room_id=?)<100 AND EXISTS(SELECT 1 FROM members WHERE room_id=? AND user_id=?)")
        .bind(Uuid::new_v4().to_string()).bind(&room).bind(label).bind(body.position_ms).bind(&room).bind(body.media_id).bind(&room).bind(&room).bind(&user.id).execute(&app.db).await?;
    if result.rows_affected() == 0 {
        return Err(ApiError::conflict(
            "The movie is unavailable or the bookmark limit was reached.",
        ));
    }
    Ok(StatusCode::CREATED)
}
pub async fn remove_bookmark(
    State(app): State<App>,
    headers: HeaderMap,
    Path((room, id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let user = auth::user(&app, &headers).await?;
    record(&app, &user.id, &room).await?;
    sqlx::query("DELETE FROM bookmarks WHERE room_id=? AND id=? AND EXISTS(SELECT 1 FROM members WHERE room_id=? AND user_id=?)")
        .bind(&room).bind(id).bind(&room).bind(&user.id).execute(&app.db).await?;
    Ok(StatusCode::NO_CONTENT)
}
