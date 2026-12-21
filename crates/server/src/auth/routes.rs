use super::sessions::{User, cookie, cookie_token, hash, session, throttle, user};
use crate::{ApiError, ApiResult, App, network::secure_cookie};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode, header},
    response::IntoResponse,
};
use rand::rngs::OsRng;
use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize)]
pub struct Credentials {
    name: String,
    password: String,
    registration_code: Option<String>,
}

pub async fn register(
    State(app): State<App>,
    headers: HeaderMap,
    Json(credentials): Json<Credentials>,
) -> ApiResult<impl IntoResponse> {
    let name = credentials.name.trim();
    if !(2..=40).contains(&name.chars().count())
        || name.chars().any(char::is_control)
        || !(8..=256).contains(&credentials.password.len())
    {
        return Err(ApiError::bad(
            "Choose a name of 2–40 characters and password of at least 8 characters.",
        ));
    }
    throttle(&app, name).await?;
    if app
        .registration_code
        .as_ref()
        .is_some_and(|code| credentials.registration_code.as_ref() != Some(code))
    {
        return Err(ApiError::forbidden());
    }
    let password = credentials.password;
    let permit = app
        .password_worker
        .clone()
        .acquire_owned()
        .await
        .map_err(ApiError::internal)?;
    let password_hash = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let salt = SaltString::generate(&mut OsRng);
        Argon2::default()
            .hash_password(password.as_bytes(), &salt)
            .map(|hash| hash.to_string())
    })
    .await
    .map_err(ApiError::internal)?
    .map_err(ApiError::internal)?;
    let user = User {
        id: uuid::Uuid::new_v4().to_string(),
        name: name.to_owned(),
    };
    if let Err(error) = sqlx::query("INSERT INTO users(id,name,password_hash) VALUES(?,?,?)")
        .bind(&user.id)
        .bind(&user.name)
        .bind(password_hash)
        .execute(&app.db)
        .await
    {
        if error
            .as_database_error()
            .is_some_and(|e| e.is_unique_violation())
        {
            return Err(ApiError::conflict("That name is already in use."));
        }
        return Err(error.into());
    }
    session(&app, user, secure_cookie(&headers)).await
}

pub async fn login(
    State(app): State<App>,
    headers: HeaderMap,
    Json(credentials): Json<Credentials>,
) -> ApiResult<impl IntoResponse> {
    let name = credentials.name.trim();
    if name.len() > 160 || credentials.password.len() > 256 {
        return Err(ApiError::unauthorized());
    }
    throttle(&app, name).await?;
    let row: Option<(String, String, String)> =
        sqlx::query_as("SELECT id,name,password_hash FROM users WHERE name=? COLLATE NOCASE")
            .bind(name)
            .fetch_optional(&app.db)
            .await?;
    let (id, name, password_hash) = row.ok_or_else(|| {
        ApiError(
            StatusCode::UNAUTHORIZED,
            "Incorrect name or password".into(),
        )
    })?;
    let permit = app
        .password_worker
        .clone()
        .acquire_owned()
        .await
        .map_err(ApiError::internal)?;
    let valid = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        PasswordHash::new(&password_hash).is_ok_and(|parsed| {
            Argon2::default()
                .verify_password(credentials.password.as_bytes(), &parsed)
                .is_ok()
        })
    })
    .await
    .map_err(ApiError::internal)?;
    if !valid {
        return Err(ApiError(
            StatusCode::UNAUTHORIZED,
            "Incorrect name or password".into(),
        ));
    }
    session(&app, User { id, name }, secure_cookie(&headers)).await
}

pub async fn me(State(app): State<App>, headers: HeaderMap) -> ApiResult<Json<User>> {
    Ok(Json(user(&app, &headers).await?))
}
pub async fn logout(State(app): State<App>, headers: HeaderMap) -> ApiResult<impl IntoResponse> {
    if let Some(raw) = cookie_token(&headers) {
        let session_hash = hash(raw);
        sqlx::query("DELETE FROM sessions WHERE token_hash=?")
            .bind(&session_hash)
            .execute(&app.db)
            .await?;
        let _ = app.session_revocations.send(session_hash);
    }
    Ok((
        [(header::SET_COOKIE, cookie(secure_cookie(&headers), "", 0))],
        StatusCode::NO_CONTENT,
    ))
}
pub async fn settings(State(app): State<App>, headers: HeaderMap) -> ApiResult<impl IntoResponse> {
    let user = user(&app, &headers).await?;
    let used: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(original_bytes+playable_bytes+caption_bytes+extra_bytes),0) FROM media WHERE owner=?",
    )
    .bind(&user.id)
    .fetch_one(&app.db)
    .await?;
    Ok(Json(
        json!({"used_bytes":used, "quota_bytes":app.quota_bytes, "max_bytes":app.max_bytes,"addresses":app.network.addresses,"ice_servers":app.ice_servers}),
    ))
}
