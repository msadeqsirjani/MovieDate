mod actor;
mod checkpoint;
mod invites;
mod removal;
mod routes;
mod selection;
mod socket;
mod tools;

use crate::{ApiError, ApiResult, App, auth};
use moviedate_protocol::Snapshot;
use serde::Serialize;

pub use actor::{RoomHandle, checkpoint_all};
pub use invites::{invite, redeem};
pub(crate) use removal::leave_all;
pub use removal::remove;
pub use routes::{create, get_room, list, rename, select_media};
pub(crate) use selection::clear_media_selections;
pub use socket::websocket;
pub use tools::{
    add_bookmark, add_watch, extras, remove_bookmark, remove_watch, schedule, update_watch,
    vote_watch,
};

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct RoomRecord {
    pub(super) id: String,
    pub(super) owner: String,
    pub(super) title: String,
    pub(super) expires_at: i64,
    pub(super) media_id: Option<String>,
    pub(super) position_ms: f64,
    pub(super) epoch: i64,
    pub(super) rev: i64,
    pub(super) pause_on_buffer: bool,
    pub(super) updated_at: i64,
    pub(super) scheduled_at: Option<i64>,
}

#[derive(Serialize)]
pub struct RoomDetails {
    pub(super) room: RoomRecord,
    pub(super) members: Vec<auth::User>,
    pub(super) state: Snapshot,
}

async fn record(app: &App, user: &str, id: &str) -> ApiResult<RoomRecord> {
    sqlx::query_as("SELECT r.* FROM rooms r JOIN members m ON m.room_id=r.id WHERE r.id=? AND m.user_id=? AND r.expires_at>unixepoch()")
        .bind(id).bind(user).fetch_optional(&app.db).await?.ok_or_else(ApiError::missing)
}
async fn members(app: &App, id: &str) -> ApiResult<Vec<auth::User>> {
    Ok(sqlx::query_as("SELECT u.id,u.name FROM users u JOIN members m ON m.user_id=u.id WHERE m.room_id=? ORDER BY u.created_at,u.id")
        .bind(id).fetch_all(&app.db).await?)
}
