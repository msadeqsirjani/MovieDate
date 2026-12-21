use super::record;
use crate::{ApiError, ApiResult, App, auth};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct WatchRow {
    id: String,
    title: String,
    watched: bool,
    voters: Option<String>,
}
#[derive(Serialize)]
pub(super) struct Watch {
    id: String,
    title: String,
    watched: bool,
    votes: Vec<String>,
}
#[derive(Deserialize)]
pub struct Vote {
    vote: bool,
}
#[derive(Deserialize)]
pub struct WatchRequest {
    title: String,
}
#[derive(Deserialize)]
pub struct WatchUpdate {
    watched: bool,
}
#[derive(Deserialize)]
pub struct Schedule {
    scheduled_at: Option<i64>,
}

pub(super) async fn list(app: &App, room: &str) -> ApiResult<Vec<Watch>> {
    let rows: Vec<WatchRow> = sqlx::query_as(
        "SELECT w.id,w.title,w.watched,(SELECT group_concat(v.user_id) FROM watchlist_votes v WHERE v.entry_id=w.id) AS voters FROM watchlist w WHERE w.room_id=? ORDER BY w.watched,w.created_at,w.id",
    )
    .bind(room)
    .fetch_all(&app.db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|row| Watch {
            id: row.id,
            title: row.title,
            watched: row.watched,
            votes: row
                .voters
                .map(|voters| voters.split(',').map(str::to_owned).collect())
                .unwrap_or_default(),
        })
        .collect())
}
pub async fn vote_watch(
    State(app): State<App>,
    headers: HeaderMap,
    Path((room, id)): Path<(String, String)>,
    Json(body): Json<Vote>,
) -> ApiResult<StatusCode> {
    let user = auth::user(&app, &headers).await?;
    record(&app, &user.id, &room).await?;
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM watchlist WHERE id=? AND room_id=?)")
            .bind(&id)
            .bind(&room)
            .fetch_one(&app.db)
            .await?;
    if !exists {
        return Err(ApiError::missing());
    }
    if body.vote {
        sqlx::query("INSERT OR IGNORE INTO watchlist_votes(entry_id,user_id) VALUES(?,?)")
            .bind(&id)
            .bind(&user.id)
            .execute(&app.db)
            .await?;
    } else {
        sqlx::query("DELETE FROM watchlist_votes WHERE entry_id=? AND user_id=?")
            .bind(&id)
            .bind(&user.id)
            .execute(&app.db)
            .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}
pub async fn add_watch(
    State(app): State<App>,
    headers: HeaderMap,
    Path(room): Path<String>,
    Json(body): Json<WatchRequest>,
) -> ApiResult<StatusCode> {
    let user = auth::user(&app, &headers).await?;
    record(&app, &user.id, &room).await?;
    let title = body.title.trim();
    if title.is_empty() || title.chars().count() > 120 || title.chars().any(char::is_control) {
        return Err(ApiError::bad("Enter a movie title up to 120 characters."));
    }
    let result = sqlx::query("INSERT INTO watchlist(id,room_id,title) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM watchlist WHERE room_id=?)<100 AND EXISTS(SELECT 1 FROM members WHERE room_id=? AND user_id=?)")
        .bind(Uuid::new_v4().to_string()).bind(&room).bind(title).bind(&room).bind(&room).bind(&user.id).execute(&app.db).await?;
    if result.rows_affected() == 0 {
        return Err(ApiError::conflict(
            "Watchlist is full or the date is unavailable.",
        ));
    }
    Ok(StatusCode::CREATED)
}
pub async fn update_watch(
    State(app): State<App>,
    headers: HeaderMap,
    Path((room, id)): Path<(String, String)>,
    Json(body): Json<WatchUpdate>,
) -> ApiResult<StatusCode> {
    let user = auth::user(&app, &headers).await?;
    record(&app, &user.id, &room).await?;
    let result = sqlx::query("UPDATE watchlist SET watched=? WHERE room_id=? AND id=? AND EXISTS(SELECT 1 FROM members WHERE room_id=? AND user_id=?)")
        .bind(body.watched).bind(&room).bind(id).bind(&room).bind(&user.id).execute(&app.db).await?;
    if result.rows_affected() == 0 {
        return Err(ApiError::missing());
    }
    Ok(StatusCode::NO_CONTENT)
}
pub async fn remove_watch(
    State(app): State<App>,
    headers: HeaderMap,
    Path((room, id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let user = auth::user(&app, &headers).await?;
    record(&app, &user.id, &room).await?;
    sqlx::query("DELETE FROM watchlist WHERE room_id=? AND id=? AND EXISTS(SELECT 1 FROM members WHERE room_id=? AND user_id=?)")
        .bind(&room).bind(id).bind(&room).bind(&user.id).execute(&app.db).await?;
    Ok(StatusCode::NO_CONTENT)
}
pub async fn schedule(
    State(app): State<App>,
    headers: HeaderMap,
    Path(room): Path<String>,
    Json(body): Json<Schedule>,
) -> ApiResult<StatusCode> {
    let user = auth::user(&app, &headers).await?;
    let date = record(&app, &user.id, &room).await?;
    let now: i64 = sqlx::query_scalar("SELECT unixepoch()")
        .fetch_one(&app.db)
        .await?;
    if body
        .scheduled_at
        .is_some_and(|value| value < now || value >= date.expires_at)
    {
        return Err(ApiError::bad(
            "Choose a future time before the date expires.",
        ));
    }
    sqlx::query("UPDATE rooms SET scheduled_at=?,updated_at=unixepoch() WHERE id=? AND EXISTS(SELECT 1 FROM members WHERE room_id=? AND user_id=?)")
        .bind(body.scheduled_at).bind(&room).bind(&room).bind(&user.id).execute(&app.db).await?;
    Ok(StatusCode::NO_CONTENT)
}
