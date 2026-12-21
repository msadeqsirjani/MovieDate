use super::{
    RoomDetails, RoomRecord,
    actor::{Event, handle},
    members, record,
};
use crate::{ApiError, ApiResult, App, auth};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
};
use moviedate_protocol::Snapshot;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::oneshot;
use uuid::Uuid;

#[derive(Deserialize)]
pub struct CreateRoom {
    title: Option<String>,
}

pub async fn create(
    State(app): State<App>,
    headers: HeaderMap,
    Json(body): Json<CreateRoom>,
) -> ApiResult<impl IntoResponse> {
    let user = auth::user(&app, &headers).await?;
    let title = body.title.as_deref().unwrap_or("Movie night").trim();
    if title.is_empty() || title.chars().count() > 80 || title.chars().any(char::is_control) {
        return Err(ApiError::bad("Enter a room name up to 80 characters."));
    }
    let id = Uuid::new_v4().to_string();
    let mut tx = app.db.begin().await?;
    sqlx::query("INSERT INTO rooms(id,owner,title,expires_at) VALUES(?,?,?,unixepoch()+2592000)")
        .bind(&id)
        .bind(&user.id)
        .bind(title)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO members(room_id,user_id) VALUES(?,?)")
        .bind(&id)
        .bind(&user.id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(json!({"id":id}))))
}
pub async fn list(State(app): State<App>, headers: HeaderMap) -> ApiResult<impl IntoResponse> {
    let user = auth::user(&app, &headers).await?;
    let records: Vec<RoomRecord> = sqlx::query_as("SELECT r.* FROM rooms r JOIN members m ON m.room_id=r.id WHERE m.user_id=? AND r.expires_at>unixepoch() ORDER BY r.updated_at DESC").bind(user.id).fetch_all(&app.db).await?;
    Ok(Json(records))
}
pub async fn get_room(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<Json<RoomDetails>> {
    let user = auth::user(&app, &headers).await?;
    let record = record(&app, &user.id, &id).await?;
    let handle = handle(&app, &record).await?;
    let state = handle.snapshot.borrow().clone();
    Ok(Json(RoomDetails {
        room: record,
        members: members(&app, &id).await?,
        state,
    }))
}

#[derive(Deserialize)]
pub struct SelectMedia {
    media_id: Option<String>,
    position_ms: Option<f64>,
}
pub async fn select_media(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<SelectMedia>,
) -> ApiResult<Json<Snapshot>> {
    let user = auth::user(&app, &headers).await?;
    let record = record(&app, &user.id, &id).await?;
    let room = handle(&app, &record).await?;
    if body
        .position_ms
        .is_some_and(|value| !value.is_finite() || value < 0.0)
    {
        return Err(ApiError::bad("Invalid movie position."));
    }
    let (reply, rx) = oneshot::channel();
    room.tx
        .send(Event::Select {
            user: user.id,
            media_id: body.media_id,
            position_ms: body.position_ms,
            reply,
        })
        .await
        .map_err(ApiError::internal)?;
    Ok(Json(rx.await.map_err(ApiError::internal)??))
}

#[derive(Deserialize)]
pub struct RenameRoom {
    title: String,
}
pub async fn rename(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<RenameRoom>,
) -> ApiResult<StatusCode> {
    let user = auth::user(&app, &headers).await?;
    record(&app, &user.id, &id).await?;
    let title = body.title.trim();
    if title.is_empty() || title.chars().count() > 80 || title.chars().any(char::is_control) {
        return Err(ApiError::bad("Enter a date name up to 80 characters."));
    }
    sqlx::query("UPDATE rooms SET title=?, updated_at=unixepoch() WHERE id=? AND EXISTS(SELECT 1 FROM members WHERE room_id=? AND user_id=?)")
        .bind(title)
        .bind(&id)
        .bind(&id)
        .bind(&user.id)
        .execute(&app.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
