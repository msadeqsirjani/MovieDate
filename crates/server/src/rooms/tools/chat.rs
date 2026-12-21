use super::super::record;
use crate::{ApiError, ApiResult, App, auth::User};
use moviedate_protocol::{ChatMessage, RoomActivity};
use std::collections::HashMap;
use uuid::Uuid;

pub(super) async fn list(app: &App, room: &str) -> ApiResult<Vec<ChatMessage>> {
    let rows: Vec<(String,String,String,String,i64)> = sqlx::query_as("SELECT c.id,c.user_id,u.name,c.text,c.created_at FROM chat_messages c JOIN users u ON u.id=c.user_id WHERE c.room_id=? ORDER BY c.rowid DESC LIMIT 100")
        .bind(room).fetch_all(&app.db).await?;
    Ok(rows
        .into_iter()
        .rev()
        .map(|(id, user_id, name, text, created_at)| ChatMessage {
            id,
            user_id,
            name,
            text,
            created_at,
        })
        .collect())
}
pub(crate) async fn message(
    app: &App,
    room: &str,
    user: &User,
    text: String,
) -> ApiResult<RoomActivity> {
    let text = text.trim();
    if text.is_empty()
        || text.chars().count() > 500
        || text.chars().any(|c| c.is_control() && c != '\n')
    {
        return Err(ApiError::bad("Write a message of up to 500 characters."));
    }
    let id = Uuid::new_v4().to_string();
    let mut tx = app.db.begin().await?;
    let created_at: Option<i64> = sqlx::query_scalar("INSERT INTO chat_messages(id,room_id,user_id,text) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM members m JOIN rooms r ON r.id=m.room_id WHERE m.room_id=? AND m.user_id=? AND r.expires_at>unixepoch()) RETURNING created_at")
        .bind(&id).bind(room).bind(&user.id).bind(text).bind(room).bind(&user.id).fetch_optional(&mut *tx).await?;
    let created_at = created_at.ok_or_else(ApiError::missing)?;
    sqlx::query("DELETE FROM chat_messages WHERE room_id=? AND rowid NOT IN (SELECT rowid FROM chat_messages WHERE room_id=? ORDER BY rowid DESC LIMIT 200)")
        .bind(room).bind(room).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(RoomActivity::Chat {
        message: ChatMessage {
            id,
            user_id: user.id.clone(),
            name: user.name.clone(),
            text: text.to_owned(),
            created_at,
        },
    })
}
pub(crate) async fn reaction(
    app: &App,
    room: &str,
    user: &User,
    emoji: String,
) -> ApiResult<RoomActivity> {
    record(app, &user.id, room).await?;
    if !["❤️", "👍", "🎉", "👏", "😂", "😮", "😢", "🤔", "👎", "😍"].contains(&emoji.as_str())
    {
        return Err(ApiError::bad("Choose a supported reaction."));
    }
    Ok(RoomActivity::Reaction {
        user_id: user.id.clone(),
        name: user.name.clone(),
        emoji,
    })
}

pub(super) async fn reads(app: &App, room: &str) -> ApiResult<HashMap<String, String>> {
    let rows: Vec<(String, String)> =
        sqlx::query_as("SELECT user_id,message_id FROM chat_reads WHERE room_id=?")
            .bind(room)
            .fetch_all(&app.db)
            .await?;
    Ok(rows.into_iter().collect())
}

pub(crate) async fn mark_read(
    app: &App,
    room: &str,
    user: &User,
    message_id: String,
) -> ApiResult<RoomActivity> {
    let stored = sqlx::query("INSERT INTO chat_reads(room_id,user_id,message_id) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM chat_messages WHERE id=? AND room_id=?) AND EXISTS(SELECT 1 FROM members WHERE room_id=? AND user_id=?) ON CONFLICT(room_id,user_id) DO UPDATE SET message_id=excluded.message_id")
        .bind(room).bind(&user.id).bind(&message_id).bind(&message_id).bind(room).bind(room).bind(&user.id)
        .execute(&app.db).await?;
    if stored.rows_affected() == 0 {
        return Err(ApiError::missing());
    }
    Ok(RoomActivity::Read {
        user_id: user.id.clone(),
        message_id,
    })
}
