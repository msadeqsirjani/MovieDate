use super::sessions::{User, cookie, cookie_token, hash, user};
use crate::{ApiError, ApiResult, App, network::secure_cookie, rooms};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode, header},
    response::IntoResponse,
};
use rand::rngs::OsRng;
use serde::Deserialize;

#[derive(Deserialize)]
pub struct PasswordChange {
    current_password: String,
    new_password: String,
}
#[derive(Deserialize)]
pub struct AccountDeletion {
    password: String,
}

pub(super) fn valid_password(password: &str) -> bool {
    (8..=256).contains(&password.len())
}

pub(super) async fn hash_password(app: &App, password: String) -> ApiResult<String> {
    let permit = app
        .password_worker
        .clone()
        .acquire_owned()
        .await
        .map_err(ApiError::internal)?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let salt = SaltString::generate(&mut OsRng);
        Argon2::default()
            .hash_password(password.as_bytes(), &salt)
            .map(|hash| hash.to_string())
    })
    .await
    .map_err(ApiError::internal)?
    .map_err(ApiError::internal)
}

async fn verify(app: &App, user: &User, password: String) -> ApiResult<()> {
    let stored: String = sqlx::query_scalar("SELECT password_hash FROM users WHERE id=?")
        .bind(&user.id)
        .fetch_one(&app.db)
        .await?;
    let permit = app
        .password_worker
        .clone()
        .acquire_owned()
        .await
        .map_err(ApiError::internal)?;
    let valid = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        PasswordHash::new(&stored).is_ok_and(|parsed| {
            Argon2::default()
                .verify_password(password.as_bytes(), &parsed)
                .is_ok()
        })
    })
    .await
    .map_err(ApiError::internal)?;
    if valid {
        Ok(())
    } else {
        Err(ApiError(
            StatusCode::FORBIDDEN,
            "Your current password is incorrect.".into(),
        ))
    }
}

async fn revoke(app: &App, user: &str, keep: Option<&str>) -> ApiResult<()> {
    let hashes: Vec<String> = sqlx::query_scalar(
        "DELETE FROM sessions WHERE user_id=? AND token_hash IS NOT ? RETURNING token_hash",
    )
    .bind(user)
    .bind(keep)
    .fetch_all(&app.db)
    .await?;
    for session in hashes {
        let _ = app.session_revocations.send(session);
    }
    Ok(())
}

pub async fn change_password(
    State(app): State<App>,
    headers: HeaderMap,
    Json(body): Json<PasswordChange>,
) -> ApiResult<StatusCode> {
    let user = user(&app, &headers).await?;
    if !valid_password(&body.new_password) {
        return Err(ApiError::bad(
            "Choose a new password of at least 8 characters.",
        ));
    }
    super::sessions::throttle(&app, &user.name).await?;
    verify(&app, &user, body.current_password).await?;
    let password_hash = hash_password(&app, body.new_password).await?;
    sqlx::query("UPDATE users SET password_hash=? WHERE id=?")
        .bind(password_hash)
        .bind(&user.id)
        .execute(&app.db)
        .await?;
    let current = cookie_token(&headers).map(hash);
    revoke(&app, &user.id, current.as_deref()).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_account(
    State(app): State<App>,
    headers: HeaderMap,
    Json(body): Json<AccountDeletion>,
) -> ApiResult<impl IntoResponse> {
    let user = user(&app, &headers).await?;
    super::sessions::throttle(&app, &user.name).await?;
    verify(&app, &user, body.password).await?;
    let media: Vec<String> = sqlx::query_scalar("SELECT id FROM media WHERE owner=?")
        .bind(&user.id)
        .fetch_all(&app.db)
        .await?;
    for id in &media {
        rooms::clear_media_selections(&app, &user.id, id).await?;
    }
    rooms::leave_all(&app, &user.id).await?;
    let jobs: Vec<String> = sqlx::query_scalar("SELECT id FROM jobs WHERE owner=?")
        .bind(&user.id)
        .fetch_all(&app.db)
        .await?;
    {
        let tokens = app.cancellations.lock().await;
        for job in &jobs {
            if let Some(token) = tokens.get(job) {
                token.cancel();
            }
        }
    }
    revoke(&app, &user.id, None).await?;
    {
        let _guard = app.import_lock.lock().await;
        let mut tx = app.db.begin().await?;
        for statement in [
            "DELETE FROM chat_messages WHERE user_id=?",
            "DELETE FROM members WHERE user_id=?",
            "DELETE FROM rooms WHERE owner=?",
            "UPDATE rooms SET media_id=NULL WHERE media_id IN (SELECT id FROM media WHERE owner=?)",
            "DELETE FROM jobs WHERE owner=?",
            "DELETE FROM media WHERE owner=?",
            "DELETE FROM users WHERE id=?",
        ] {
            sqlx::query(statement)
                .bind(&user.id)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
    }
    remove_files(&app, "media", &media).await;
    remove_files(&app, "tmp", &jobs).await;
    {
        let mut tokens = app.cancellations.lock().await;
        for job in &jobs {
            tokens.remove(job);
        }
    }
    Ok((
        [(header::SET_COOKIE, cookie(secure_cookie(&headers), "", 0))],
        StatusCode::NO_CONTENT,
    ))
}

async fn remove_files(app: &App, folder: &str, ids: &[String]) {
    let Ok(mut entries) = tokio::fs::read_dir(app.data.join(folder)).await else {
        return;
    };
    while let Ok(Some(entry)) = entries.next_entry().await {
        let name = entry.file_name().to_string_lossy().into_owned();
        if ids.iter().any(|id| {
            name.strip_prefix(id.as_str())
                .is_some_and(|rest| rest.starts_with('.'))
        }) {
            let _ = tokio::fs::remove_file(entry.path()).await;
        }
    }
}

/// `moviedate reset-password <name>` with the new password on standard input.
pub async fn reset_from_cli(name: &str) -> anyhow::Result<()> {
    let data =
        std::path::PathBuf::from(std::env::var("MOVIEDATE_DATA").unwrap_or_else(|_| "data".into()));
    let db = crate::storage::open(&data).await?;
    let mut password = String::new();
    eprintln!("New password for {name} (input is read from standard input):");
    std::io::stdin().read_line(&mut password)?;
    let password = password.trim_end_matches(['\r', '\n']).to_owned();
    anyhow::ensure!(
        valid_password(&password),
        "Passwords need at least 8 characters."
    );
    let password_hash = tokio::task::spawn_blocking(move || {
        let salt = SaltString::generate(&mut OsRng);
        Argon2::default()
            .hash_password(password.as_bytes(), &salt)
            .map(|hash| hash.to_string())
            .map_err(|error| anyhow::anyhow!("{error}"))
    })
    .await??;
    let updated = sqlx::query("UPDATE users SET password_hash=? WHERE name=? COLLATE NOCASE")
        .bind(password_hash)
        .bind(name)
        .execute(&db)
        .await?;
    anyhow::ensure!(updated.rows_affected() == 1, "No account named {name}.");
    sqlx::query(
        "DELETE FROM sessions WHERE user_id=(SELECT id FROM users WHERE name=? COLLATE NOCASE)",
    )
    .bind(name)
    .execute(&db)
    .await?;
    eprintln!("Password updated. Existing sign-ins for {name} were revoked.");
    Ok(())
}
