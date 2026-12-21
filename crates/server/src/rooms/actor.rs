use super::{
    RoomRecord,
    checkpoint::{change_media, save},
    removal::remove_date,
};
use crate::{ApiError, ApiResult, App, auth};
use moviedate_protocol::{Command, RoomActivity, Snapshot};
use moviedate_sync_engine::Timeline;
use std::time::Duration;
use tokio::sync::{broadcast, mpsc, oneshot, watch};

#[derive(Clone)]
pub struct RoomHandle {
    pub(super) tx: mpsc::Sender<Event>,
    pub(super) snapshot: watch::Receiver<Snapshot>,
    pub(super) activity: broadcast::Sender<RoomActivity>,
}
pub(super) enum Event {
    Join {
        user: auth::User,
        connection: String,
        reply: oneshot::Sender<ApiResult<()>>,
    },
    Leave {
        user: String,
        connection: String,
    },
    Ready {
        user: String,
        connection: String,
        epoch: u64,
        rev: u64,
        ready: bool,
    },
    Command {
        user: String,
        connection: String,
        command: Command,
        reply: oneshot::Sender<Result<(u64, u64), &'static str>>,
    },
    Select {
        user: String,
        media_id: Option<String>,
        position_ms: Option<f64>,
        reply: oneshot::Sender<ApiResult<Snapshot>>,
    },
    RemoveMedia {
        user: String,
        media_id: String,
        reply: oneshot::Sender<ApiResult<()>>,
    },
    RemoveDate {
        user: String,
        reply: oneshot::Sender<ApiResult<()>>,
    },
    Checkpoint {
        reply: oneshot::Sender<()>,
    },
}

pub(super) async fn handle(app: &App, record: &RoomRecord) -> ApiResult<RoomHandle> {
    let mut rooms = app.rooms.lock().await;
    if let Some(room) = rooms.get(&record.id).filter(|r| !r.tx.is_closed()) {
        return Ok(room.clone());
    }
    let record: RoomRecord =
        sqlx::query_as("SELECT * FROM rooms WHERE id=? AND expires_at>unixepoch()")
            .bind(&record.id)
            .fetch_optional(&app.db)
            .await?
            .ok_or_else(ApiError::missing)?;
    let duration = match &record.media_id {
        Some(id) => sqlx::query_scalar("SELECT duration_ms FROM media WHERE id=?")
            .bind(id)
            .fetch_optional(&app.db)
            .await?
            .unwrap_or(0.0),
        None => 0.0,
    };
    let timeline = Timeline::new(
        record.media_id.clone(),
        duration,
        record.position_ms,
        record.epoch as u64,
        record.rev as u64 + 1,
        record.pause_on_buffer,
    );
    let (tx, rx) = mpsc::channel(64);
    let (state_tx, snapshot) = watch::channel(timeline.state.clone());
    tokio::spawn(actor(
        app.clone(),
        record.id.clone(),
        timeline,
        rx,
        state_tx,
    ));
    let room = RoomHandle {
        tx,
        snapshot,
        activity: broadcast::channel(256).0,
    };
    rooms.insert(record.id.clone(), room.clone());
    Ok(room)
}

async fn actor(
    app: App,
    id: String,
    mut timeline: Timeline,
    mut rx: mpsc::Receiver<Event>,
    state: watch::Sender<Snapshot>,
) {
    let mut timer = tokio::time::interval(Duration::from_secs(1));
    let mut elapsed = 0;
    let mut idle_seconds = 0;
    loop {
        let before = timeline.state.rev;
        let mut checkpoint = false;
        let mut changed = true;
        tokio::select! {
            event = rx.recv() => match event {
                Some(Event::Join { user, connection, reply }) => {
                    let result = super::record(&app, &user.id, &id).await.map(|_| {
                        timeline.join(user.id, user.name, connection, app.now());
                    });
                    let _ = reply.send(result);
                }
                Some(Event::Leave { user, connection }) => {
                    timeline.leave(&user,&connection,app.now());
                    checkpoint = true;
                }
                Some(Event::Ready { user, connection, epoch, rev, ready }) => timeline.ready(&user,&connection,epoch,rev,ready,app.now()),
                Some(Event::Command { user, connection, command, reply }) => {
                    let result = timeline.command(&user,&connection,command,app.now()).map(|()| (timeline.state.epoch,timeline.state.rev));
                    let _ = reply.send(result);
                }
                Some(Event::Select { user, media_id, position_ms, reply }) => {
                    let result = match super::record(&app, &user, &id).await {
                        Ok(_) => change_media(&app,&id,&user,media_id,position_ms,&mut timeline).await,
                        Err(error) => Err(error),
                    };
                    let _ = reply.send(result);
                }
                Some(Event::RemoveMedia { user, media_id, reply }) => {
                    let result = if timeline.state.media_id.as_deref() == Some(&media_id) {
                        change_media(&app, &id, &user, None, None, &mut timeline).await.map(|_| ())
                    } else {
                        Ok(())
                    };
                    let _ = reply.send(result);
                }
                Some(Event::RemoveDate { user, reply }) => {
                    match remove_date(&app, &id, &user, &mut timeline).await {
                        Ok(deleted) => {
                            let _ = reply.send(Ok(()));
                            if deleted { break; }
                        }
                        Err(error) => { let _ = reply.send(Err(error)); }
                    }
                }
                Some(Event::Checkpoint { reply }) => {
                    if let Err(error) = save(&app,&id,&timeline).await { tracing::error!(?error,"checkpoint failed"); }
                    let _ = reply.send(());
                    changed = false;
                }
                None => break,
            },
            _ = timer.tick() => {
                timeline.tick(app.now());
                elapsed += 1;
                if timeline.state.participants.is_empty() { idle_seconds += 1; }
                if elapsed >= 10 {
                    elapsed = 0;
                    checkpoint = timeline.state.media_id.is_some();
                    let active: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM rooms WHERE id=? AND expires_at>unixepoch())")
                        .bind(&id).fetch_one(&app.db).await.unwrap_or(false);
                    if !active {
                        break;
                    }
                }
            }
        }
        if !timeline.state.participants.is_empty() {
            idle_seconds = 0;
        }
        if idle_seconds >= 120 {
            if let Err(error) = save(&app, &id, &timeline).await {
                tracing::error!(?error, "final checkpoint failed");
            }
            break;
        }
        if changed {
            state.send_replace(timeline.state.clone());
        }
        if (checkpoint || before != timeline.state.rev)
            && let Err(error) = save(&app, &id, &timeline).await
        {
            tracing::error!(?error, "checkpoint failed");
        }
    }
    rx.close();
    let mut rooms = app.rooms.lock().await;
    if rooms.get(&id).is_some_and(|room| room.tx.is_closed()) {
        rooms.remove(&id);
    }
}

pub async fn checkpoint_all(app: &App) {
    let handles = app.rooms.lock().await.values().cloned().collect::<Vec<_>>();
    for room in handles {
        let (reply, rx) = oneshot::channel();
        if room.tx.send(Event::Checkpoint { reply }).await.is_ok() {
            let _ = rx.await;
        }
    }
}
