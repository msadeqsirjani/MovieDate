use super::catalog::{TrackInfo, track};
use crate::{ApiError, ApiResult, App, auth, importer::remaining, media::accessible};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize)]
pub struct SubtitleUpload {
    label: String,
    language: String,
    text: String,
}
fn webvtt(text: &str) -> ApiResult<String> {
    let text = text
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    if text.len() > 1024 * 1024 || text.contains('\0') || !text.contains("-->") {
        return Err(ApiError::bad(
            "Choose a valid SRT or WebVTT subtitle file under 1 MiB.",
        ));
    }
    if text.starts_with("WEBVTT") {
        return Ok(text);
    }
    let mut result = String::from("WEBVTT\n\n");
    for line in text.lines() {
        if line.contains("-->") {
            result.push_str(&line.replace(',', "."));
        } else {
            result.push_str(line);
        }
        result.push('\n');
    }
    Ok(result)
}
pub async fn upload(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<SubtitleUpload>,
) -> ApiResult<Json<TrackInfo>> {
    let user = auth::user(&app, &headers).await?;
    let label = body.label.trim();
    let lang = body.language.trim();
    if label.is_empty()
        || label.chars().count() > 80
        || label.chars().any(char::is_control)
        || lang.len() > 20
        || !lang.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err(ApiError::bad("Choose a valid subtitle label and language."));
    }
    let text = webvtt(&body.text)?;
    let _guard = app.import_lock.lock().await;
    let media = accessible(&app, &user.id, &id).await?;
    if media.owner != user.id {
        return Err(ApiError::forbidden());
    }
    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM media_tracks WHERE media_id=? AND stream_index IS NULL",
    )
    .bind(&id)
    .fetch_one(&app.db)
    .await?;
    if count >= 16
        || remaining(&app, &user.id)
            .await
            .map_err(ApiError::internal)?
            < text.len() as u64
    {
        return Err(ApiError::conflict(
            "Subtitle limit or storage quota reached.",
        ));
    }
    let track_id = Uuid::new_v4().to_string();
    let path = app.data.join("media").join(format!("{id}.{track_id}.vtt"));
    tokio::fs::write(&path, text.as_bytes()).await?;
    let result=async {
        let mut tx=app.db.begin().await?;
        sqlx::query("INSERT INTO media_tracks(id,media_id,kind,codec,label,language,bytes,ready) VALUES(?,?,'subtitles','webvtt',?,?,?,1)")
            .bind(&track_id).bind(&id).bind(label).bind(if lang.is_empty(){"und"}else{lang}).bind(text.len() as i64).execute(&mut *tx).await?;
        sqlx::query("UPDATE media SET extra_bytes=extra_bytes+? WHERE id=?").bind(text.len() as i64).bind(&id).execute(&mut *tx).await?;
        tx.commit().await?;
        Ok::<(),sqlx::Error>(())
    }.await;
    if let Err(error) = result {
        let _ = tokio::fs::remove_file(path).await;
        return Err(error.into());
    }
    Ok(Json(track(&app, &id, &track_id).await?.info()))
}
pub async fn remove(
    State(app): State<App>,
    headers: HeaderMap,
    Path((media_id, track_id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let user = auth::user(&app, &headers).await?;
    let _guard = app.import_lock.lock().await;
    let media = accessible(&app, &user.id, &media_id).await?;
    if media.owner != user.id {
        return Err(ApiError::forbidden());
    }
    let current = track(&app, &media_id, &track_id).await?;
    if current.stream_index.is_some() || current.legacy {
        return Err(ApiError::conflict(
            "Only uploaded subtitles can be removed.",
        ));
    }
    let mut tx = app.db.begin().await?;
    sqlx::query("DELETE FROM media_tracks WHERE id=?")
        .bind(&track_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE media SET extra_bytes=MAX(0,extra_bytes-?) WHERE id=?")
        .bind(current.bytes)
        .bind(&media_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    let _ = tokio::fs::remove_file(app.data.join("media").join(current.filename())).await;
    Ok(StatusCode::NO_CONTENT)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn converts_srt_timestamps() {
        let text = webvtt("1\n00:00:01,000 --> 00:00:03,500\nHello, cinema\n").unwrap();
        assert!(text.starts_with("WEBVTT\n\n"));
        assert!(text.contains("00:00:01.000 --> 00:00:03.500"));
        assert!(text.contains("Hello, cinema"));
    }
}
