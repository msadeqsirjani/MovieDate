use crate::{ApiError, ApiResult, App};
use axum::{
    Json,
    http::{HeaderMap, StatusCode, header},
    response::IntoResponse,
};
use rand::{RngCore, rngs::OsRng};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct User {
    pub id: String,
    pub name: String,
}

pub fn token() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    hex::encode(bytes)
}
pub fn hash(value: &str) -> String {
    hex::encode(Sha256::digest(value.as_bytes()))
}

pub(crate) fn cookie_token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .find_map(|cookie| cookie.trim().strip_prefix("moviedate_session="))
}
pub async fn user(app: &App, headers: &HeaderMap) -> ApiResult<User> {
    let token = cookie_token(headers).ok_or_else(ApiError::unauthorized)?;
    sqlx::query_as("SELECT u.id,u.name FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires_at>unixepoch()")
        .bind(hash(token)).fetch_optional(&app.db).await?.ok_or_else(ApiError::unauthorized)
}

pub(super) async fn throttle(app: &App, name: &str) -> ApiResult<()> {
    let mut attempts = app.auth_attempts.lock().await;
    attempts.retain(|_, (start, _)| start.elapsed() < Duration::from_secs(60));
    for key in [
        String::from("global"),
        format!("name:{}", name.to_lowercase()),
    ] {
        let limit = if key == "global" { 40 } else { 6 };
        let entry = attempts.entry(key).or_insert((Instant::now(), 0));
        if entry.1 >= limit {
            return Err(ApiError(
                StatusCode::TOO_MANY_REQUESTS,
                "Too many sign-in attempts. Wait a minute.".into(),
            ));
        }
        entry.1 += 1;
    }
    Ok(())
}

pub(super) fn cookie(secure: bool, value: &str, age: u32) -> String {
    let secure = if secure { "; Secure" } else { "" };
    format!("moviedate_session={value}; Path=/; HttpOnly; SameSite=Lax; Max-Age={age}{secure}")
}
pub(super) async fn session(
    app: &App,
    user: User,
    secure: bool,
) -> ApiResult<impl IntoResponse + use<>> {
    let raw = token();
    sqlx::query(
        "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,unixepoch()+2592000)",
    )
    .bind(hash(&raw))
    .bind(&user.id)
    .execute(&app.db)
    .await?;
    Ok((
        [(header::SET_COOKIE, cookie(secure, &raw, 2592000))],
        Json(user),
    ))
}
