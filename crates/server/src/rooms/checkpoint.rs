use crate::{ApiError, ApiResult, App, media};
use moviedate_protocol::Snapshot;
use moviedate_sync_engine::Timeline;
use sqlx::{Sqlite, Transaction};

pub(super) async fn save(app: &App, id: &str, timeline: &Timeline) -> ApiResult<()> {
    let mut tx = app.db.begin().await?;
    save_in_transaction(&mut tx, id, timeline, app.now()).await?;
    tx.commit().await?;
    Ok(())
}

pub(super) async fn save_in_transaction(
    tx: &mut Transaction<'_, Sqlite>,
    id: &str,
    timeline: &Timeline,
    now: f64,
) -> ApiResult<()> {
    let state = &timeline.state;
    let position = timeline.position(now);
    let result = sqlx::query("UPDATE rooms SET media_id=?, position_ms=?, epoch=?, rev=?, pause_on_buffer=?, updated_at=unixepoch() WHERE id=?")
        .bind(&state.media_id).bind(position).bind(state.epoch as i64).bind(state.rev as i64).bind(state.pause_on_buffer).bind(id).execute(&mut **tx).await?;
    if result.rows_affected() == 0 {
        return Err(ApiError::missing());
    }
    if let Some(media) = &state.media_id {
        sqlx::query("INSERT INTO watch_history(room_id,media_id,position_ms) VALUES(?,?,?) ON CONFLICT(room_id,media_id) DO UPDATE SET position_ms=excluded.position_ms,updated_at=unixepoch()")
            .bind(id).bind(media).bind(position).execute(&mut **tx).await?;
    }
    Ok(())
}

pub(super) async fn change_media(
    app: &App,
    id: &str,
    user: &str,
    media_id: Option<String>,
    position_ms: Option<f64>,
    timeline: &mut Timeline,
) -> ApiResult<Snapshot> {
    // Serialize against media deletion and other imports for the metadata transaction.
    let _guard = app.import_lock.lock().await;
    save(app, id, timeline).await?;
    let mut next = timeline.clone();
    if let Some(media_id) = media_id {
        let media = media::accessible(app, user, &media_id).await?;
        let position: Option<f64> = sqlx::query_scalar(
            "SELECT position_ms FROM watch_history WHERE room_id=? AND media_id=?",
        )
        .bind(id)
        .bind(&media.id)
        .fetch_optional(&app.db)
        .await?;
        if media.owner != user && position.is_none() {
            return Err(ApiError::conflict(
                "Only the movie owner can share it with a different date.",
            ));
        }
        next.select(
            media.id,
            media.duration_ms,
            position_ms.or(position).unwrap_or(0.0),
            app.now(),
        );
    } else {
        next.clear_media(app.now());
    }
    save(app, id, &next).await?;
    *timeline = next;
    Ok(timeline.state.clone())
}
