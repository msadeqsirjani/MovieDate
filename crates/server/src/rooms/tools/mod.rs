mod bookmarks;
mod chat;
mod plan;

pub use bookmarks::{add_bookmark, remove_bookmark};
pub(super) use chat::{mark_read, message, reaction};
pub use plan::{add_watch, remove_watch, schedule, update_watch, vote_watch};

use super::record;
use crate::{ApiResult, App, auth};
use axum::{
    Json,
    extract::{Path, State},
    http::HeaderMap,
};
use serde_json::json;

pub async fn extras(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<impl axum::response::IntoResponse> {
    let user = auth::user(&app, &headers).await?;
    let room = record(&app, &user.id, &id).await?;
    Ok(Json(json!({
        "scheduled_at": room.scheduled_at,
        "watchlist": plan::list(&app, &id).await?,
        "bookmarks": bookmarks::list(&app, &id).await?,
        "history": bookmarks::history(&app, &id).await?,
        "messages": chat::list(&app, &id).await?,
        "reads": chat::reads(&app, &id).await?,
    })))
}
