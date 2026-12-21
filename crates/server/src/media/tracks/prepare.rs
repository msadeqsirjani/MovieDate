use super::catalog::{Track, track};
use crate::{
    ApiError, ApiResult, App,
    importer::{ffmpeg, identify, remaining},
    media::library::Media,
};
use uuid::Uuid;

pub(super) async fn prepared(app: &App, media: &Media, track_id: &str) -> ApiResult<Track> {
    let current = track(app, &media.id, track_id).await?;
    if current.ready {
        return Ok(current);
    }
    let _lock = app.track_lock.lock().await;
    let current = track(app, &media.id, track_id).await?;
    if current.ready {
        return Ok(current);
    }
    let stream = current.stream_index.ok_or_else(ApiError::missing)?;
    let _worker = app.workers.acquire().await.map_err(ApiError::internal)?;
    let budget = remaining(app, &media.owner)
        .await
        .map_err(ApiError::internal)?
        .min(app.max_bytes);
    if budget < 1024 {
        return Err(ApiError::conflict(
            "Storage quota leaves no space for this track.",
        ));
    }
    let limit = budget.to_string();
    let source = app
        .data
        .join("media")
        .join(format!("{}.original", media.id));
    let output = app
        .data
        .join("tmp")
        .join(format!("{}.track", Uuid::new_v4()));
    let result = async {
        let (format, _) = identify(&source).await.map_err(ApiError::internal)?;
        let map = format!("0:{stream}");
        let args = if current.kind == "audio" {
            vec![
                "-map",
                &map,
                "-vn",
                "-sn",
                "-c:a",
                if current.codec == "aac" {
                    "copy"
                } else {
                    "aac"
                },
                "-movflags",
                "+faststart",
                "-f",
                "ipod",
                "-fs",
                &limit,
            ]
        } else {
            vec![
                "-map", &map, "-c:s", "webvtt", "-f", "webvtt", "-fs", &limit,
            ]
        };
        ffmpeg(&source, format, &args, &output)
            .await
            .map_err(|_| ApiError::bad("This track could not be prepared."))?;
        let bytes = tokio::fs::metadata(&output).await?.len();
        if bytes == 0 || bytes >= budget {
            return Err(ApiError::conflict("Track exceeds the storage limit."));
        }
        let _guard = app.import_lock.lock().await;
        track(app, &media.id, track_id).await?;
        if remaining(app, &media.owner)
            .await
            .map_err(ApiError::internal)?
            < bytes
        {
            return Err(ApiError::conflict("Storage quota exceeded."));
        }
        let target = app.data.join("media").join(current.filename());
        tokio::fs::rename(&output, &target).await?;
        let saved = async {
            let mut tx = app.db.begin().await?;
            sqlx::query("UPDATE media_tracks SET bytes=?,ready=1 WHERE id=?")
                .bind(bytes as i64)
                .bind(track_id)
                .execute(&mut *tx)
                .await?;
            sqlx::query("UPDATE media SET extra_bytes=extra_bytes+? WHERE id=?")
                .bind(bytes as i64)
                .bind(&media.id)
                .execute(&mut *tx)
                .await?;
            tx.commit().await?;
            Ok::<(), sqlx::Error>(())
        }
        .await;
        if let Err(error) = saved {
            let _ = tokio::fs::remove_file(target).await;
            return Err(error.into());
        }
        track(app, &media.id, track_id).await
    }
    .await;
    let _ = tokio::fs::remove_file(output).await;
    result
}
