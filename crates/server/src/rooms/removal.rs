use super::{
    actor::{Event, handle},
    checkpoint::save_in_transaction,
    record,
};
use crate::{ApiError, ApiResult, App, auth};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use moviedate_sync_engine::Timeline;
use tokio::sync::oneshot;

pub async fn remove(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<StatusCode> {
    let user = auth::user(&app, &headers).await?;
    let record = record(&app, &user.id, &id).await?;
    let room = handle(&app, &record).await?;
    let (reply, response) = oneshot::channel();
    room.tx
        .send(Event::RemoveDate {
            user: user.id,
            reply,
        })
        .await
        .map_err(ApiError::internal)?;
    response.await.map_err(ApiError::internal)??;
    Ok(StatusCode::NO_CONTENT)
}

/// True means the owner deleted the room and its actor should stop.
pub(super) async fn remove_date(
    app: &App,
    id: &str,
    user: &str,
    timeline: &mut Timeline,
) -> ApiResult<bool> {
    let _guard = app.import_lock.lock().await;
    let mut tx = app.db.begin().await?;
    let deleted =
        sqlx::query("DELETE FROM rooms WHERE id=? AND owner=? AND expires_at>unixepoch()")
            .bind(id)
            .bind(user)
            .execute(&mut *tx)
            .await?;
    if deleted.rows_affected() == 1 {
        tx.commit().await?;
        return Ok(true);
    }
    let removed = sqlx::query("DELETE FROM members WHERE room_id=? AND user_id=? AND EXISTS(SELECT 1 FROM rooms WHERE id=? AND expires_at>unixepoch() AND owner!=?)")
        .bind(id).bind(user).bind(id).bind(user).execute(&mut *tx).await?;
    if removed.rows_affected() != 1 {
        return Err(ApiError::missing());
    }
    let mut next = timeline.clone();
    next.remove_user(user, app.now());
    let selected_owned: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM media WHERE id=? AND owner=?)")
            .bind(next.state.media_id.as_deref())
            .bind(user)
            .fetch_one(&mut *tx)
            .await?;
    if selected_owned {
        next.clear_media(app.now());
    }
    save_in_transaction(&mut tx, id, &next, app.now()).await?;
    sqlx::query("DELETE FROM watch_history WHERE room_id=? AND media_id IN (SELECT id FROM media WHERE owner=?)")
        .bind(id).bind(user).execute(&mut *tx).await?;
    sqlx::query("DELETE FROM bookmarks WHERE room_id=? AND media_id IN (SELECT id FROM media WHERE owner=?)")
        .bind(id).bind(user).execute(&mut *tx).await?;
    tx.commit().await?;
    *timeline = next;
    Ok(false)
}

/// Leave every date the user belongs to, deleting the ones they created.
pub(crate) async fn leave_all(app: &App, user: &str) -> ApiResult<()> {
    let records: Vec<super::RoomRecord> = sqlx::query_as(
        "SELECT r.* FROM rooms r JOIN members m ON m.room_id=r.id WHERE m.user_id=? AND r.expires_at>unixepoch()",
    )
    .bind(user)
    .fetch_all(&app.db)
    .await?;
    for record in records {
        let room = handle(app, &record).await?;
        let (reply, response) = oneshot::channel();
        room.tx
            .send(Event::RemoveDate {
                user: user.to_owned(),
                reply,
            })
            .await
            .map_err(ApiError::internal)?;
        response.await.map_err(ApiError::internal)??;
    }
    Ok(())
}
