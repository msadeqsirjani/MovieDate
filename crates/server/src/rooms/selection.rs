use super::{
    RoomRecord,
    actor::{Event, handle},
};
use crate::{ApiError, ApiResult, App};
use tokio::sync::oneshot;

/// Clear the selected movie in each date through its authoritative room actor.
pub(crate) async fn clear_media_selections(
    app: &App,
    owner: &str,
    media_id: &str,
) -> ApiResult<()> {
    let records: Vec<RoomRecord> =
        sqlx::query_as("SELECT * FROM rooms WHERE media_id=? AND expires_at>unixepoch()")
            .bind(media_id)
            .fetch_all(&app.db)
            .await?;
    for record in records {
        if let Err(error) = clear_selection(app, &record, owner, media_id).await {
            // A concurrent date deletion may have already removed this selection.
            let still_selected: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM rooms WHERE id=? AND media_id=? AND expires_at>unixepoch())")
                .bind(&record.id).bind(media_id).fetch_one(&app.db).await?;
            if still_selected {
                return Err(error);
            }
        }
    }
    Ok(())
}

async fn clear_selection(
    app: &App,
    record: &RoomRecord,
    owner: &str,
    media_id: &str,
) -> ApiResult<()> {
    let room = handle(app, record).await?;
    let (reply, response) = oneshot::channel();
    room.tx
        .send(Event::RemoveMedia {
            user: owner.to_owned(),
            media_id: media_id.to_owned(),
            reply,
        })
        .await
        .map_err(ApiError::internal)?;
    response.await.map_err(ApiError::internal)?
}
