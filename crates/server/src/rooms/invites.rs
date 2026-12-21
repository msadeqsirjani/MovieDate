use super::record;
use crate::{ApiError, ApiResult, App, auth};
use axum::{
    Json,
    extract::{Path, State},
    http::HeaderMap,
    response::IntoResponse,
};
use serde::Deserialize;
use serde_json::json;

pub async fn invite(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let user = auth::user(&app, &headers).await?;
    let room = record(&app, &user.id, &id).await?;
    if room.owner != user.id {
        return Err(ApiError::forbidden());
    }
    let mut tx = app.db.begin().await?;
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM members WHERE room_id=?")
        .bind(&id)
        .fetch_one(&mut *tx)
        .await?;
    if count >= 2 {
        return Err(ApiError::conflict("Your partner has already joined."));
    }
    let raw = auth::token();
    sqlx::query("UPDATE invites SET used_at=unixepoch() WHERE room_id=? AND used_at IS NULL")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO invites(token_hash,room_id,expires_at) VALUES(?,?,MIN(unixepoch()+86400,?))",
    )
    .bind(auth::hash(&raw))
    .bind(&id)
    .bind(room.expires_at)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    // A URL fragment keeps the secret out of access logs and Referrer headers.
    let urls = app
        .network
        .addresses
        .iter()
        .map(|address| {
            json!({
                "label":address.label, "url":format!("{}/#invite={}", address.url, raw)
            })
        })
        .collect::<Vec<_>>();
    Ok(Json(json!({
        "url":format!("{}/#invite={}",app.network.invitation_origin(&headers),raw),
        "urls":urls, "token":raw, "expires_in":86400
    })))
}
#[derive(Deserialize)]
pub struct Redeem {
    token: String,
}
pub async fn redeem(
    State(app): State<App>,
    headers: HeaderMap,
    Json(body): Json<Redeem>,
) -> ApiResult<impl IntoResponse> {
    let user = auth::user(&app, &headers).await?;
    let mut tx = app.db.begin().await?;
    // First UPDATE obtains the SQLite write lock, making redemption single-use even under concurrency.
    let room_id: Option<String> = sqlx::query_scalar("UPDATE invites SET used_at=unixepoch() WHERE token_hash=? AND expires_at>unixepoch() AND used_at IS NULL AND EXISTS(SELECT 1 FROM rooms WHERE id=room_id AND expires_at>unixepoch()) RETURNING room_id")
        .bind(auth::hash(&body.token)).fetch_optional(&mut *tx).await?;
    let room_id = room_id
        .ok_or_else(|| ApiError::bad("This invitation has expired or already been used."))?;
    let existing: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM members WHERE room_id=? AND user_id=?)")
            .bind(&room_id)
            .bind(&user.id)
            .fetch_one(&mut *tx)
            .await?;
    if existing {
        return Err(ApiError::conflict("You are already a member of this date."));
    }
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM members WHERE room_id=?")
        .bind(&room_id)
        .fetch_one(&mut *tx)
        .await?;
    if count >= 2 {
        return Err(ApiError::conflict("This date already has two people."));
    }
    sqlx::query("INSERT INTO members(room_id,user_id) VALUES(?,?)")
        .bind(&room_id)
        .bind(&user.id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(json!({"id":room_id})))
}
