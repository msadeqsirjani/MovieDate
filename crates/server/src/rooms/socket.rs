use super::{
    actor::{Event, RoomHandle, handle},
    record,
};
use crate::{ApiError, ApiResult, App, auth};
use axum::{
    extract::{
        Path, State, WebSocketUpgrade,
        ws::{Message, WebSocket},
    },
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
};
use moviedate_protocol::{ClientMessage, Command, Envelope, RoomActivity, ServerMessage, VERSION};
use std::time::Duration;
use tokio::sync::{broadcast, oneshot};
use uuid::Uuid;

struct Identity {
    user: auth::User,
    headers: HeaderMap,
    session_hash: String,
    revocations: broadcast::Receiver<String>,
}

pub async fn websocket(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    upgrade: WebSocketUpgrade,
) -> ApiResult<impl IntoResponse> {
    let revocations = app.session_revocations.subscribe();
    let session_hash = auth::cookie_token(&headers)
        .map(auth::hash)
        .ok_or_else(ApiError::unauthorized)?;
    let user = auth::user(&app, &headers).await?;
    let record = record(&app, &user.id, &id).await?;
    let room = handle(&app, &record).await?;
    Ok(upgrade
        .max_message_size(16 * 1024)
        .max_frame_size(16 * 1024)
        .on_upgrade(move |socket| {
            connection(
                app,
                id,
                room,
                Identity {
                    user,
                    headers,
                    session_hash,
                    revocations,
                },
                socket,
            )
        }))
}
async fn send(socket: &mut WebSocket, message: ServerMessage<'_>) -> bool {
    let Ok(text) = serde_json::to_string(&message) else {
        return false;
    };
    matches!(
        tokio::time::timeout(
            Duration::from_secs(3),
            socket.send(Message::Text(text.into()))
        )
        .await,
        Ok(Ok(()))
    )
}
async fn connection(
    app: App,
    room_id: String,
    mut room: RoomHandle,
    identity: Identity,
    mut socket: WebSocket,
) {
    let Identity {
        user,
        headers,
        session_hash,
        mut revocations,
    } = identity;
    if auth::user(&app, &headers).await.is_err() {
        let _ = send(&mut socket, ServerMessage::SignedOut { v: VERSION }).await;
        return;
    }
    let connection = Uuid::new_v4().to_string();
    let (reply, rx) = oneshot::channel();
    if room
        .tx
        .send(Event::Join {
            user: user.clone(),
            connection: connection.clone(),
            reply,
        })
        .await
        .is_err()
        || !matches!(rx.await, Ok(Ok(())))
    {
        let _ = send(&mut socket, ServerMessage::Closed { v: VERSION }).await;
        return;
    }
    let mut heartbeat = tokio::time::interval(Duration::from_secs(5));
    let mut last_seen = std::time::Instant::now();
    let mut rate_window = std::time::Instant::now();
    let mut count = 0;
    let mut activity = room.activity.subscribe();
    let initial = room.snapshot.borrow().clone();
    if send(&mut socket, ServerMessage::State { state: &initial }).await
        && send(
            &mut socket,
            ServerMessage::Welcome {
                v: VERSION,
                connection: &connection,
            },
        )
        .await
    {
        loop {
            tokio::select! {
                change = room.snapshot.changed() => {
                    if change.is_err() {
                        let _ = send(&mut socket, ServerMessage::Closed { v: VERSION }).await;
                        break;
                    }
                    let snapshot = room.snapshot.borrow_and_update().clone();
                    if !snapshot.participants.iter().any(|participant| participant.id == user.id) {
                        let _ = send(&mut socket, ServerMessage::Closed { v: VERSION }).await;
                        break;
                    }
                    if !send(&mut socket,ServerMessage::State { state: &snapshot }).await { break; }
                }
                _ = heartbeat.tick() => {
                    if last_seen.elapsed() > Duration::from_secs(15) { break; }
                    if let Err(error) = auth::user(&app,&headers).await {
                        if error.0 == StatusCode::UNAUTHORIZED { let _ = send(&mut socket, ServerMessage::SignedOut { v: VERSION }).await; }
                        break;
                    }
                    if let Err(error) = record(&app,&user.id,&room_id).await {
                        if error.0 == StatusCode::NOT_FOUND { let _ = send(&mut socket, ServerMessage::Closed { v: VERSION }).await; }
                        break;
                    }
                    if !matches!(tokio::time::timeout(Duration::from_secs(3), socket.send(Message::Ping(Vec::new().into()))).await, Ok(Ok(()))) { break; }
                }
                revoked = revocations.recv() => {
                    let revoked = match revoked {
                        Ok(hash) => hash == session_hash,
                        Err(broadcast::error::RecvError::Lagged(_)) => auth::user(&app, &headers).await.is_err_and(|error| error.0 == StatusCode::UNAUTHORIZED),
                        Err(broadcast::error::RecvError::Closed) => break,
                    };
                    if revoked {
                        let _ = send(&mut socket, ServerMessage::SignedOut { v: VERSION }).await;
                        break;
                    }
                }
                event = activity.recv() => {
                    if let Ok(event) = event
                        && event.delivers_to(&connection)
                        && !send(&mut socket, ServerMessage::Activity { v: VERSION, event: &event }).await { break; }
                }
                message = socket.recv() => {
                    let Some(Ok(message)) = message else { break; };
                    last_seen = std::time::Instant::now();
                    let Message::Text(message) = message else {
                        if matches!(message,Message::Close(_)) { break; }
                        continue;
                    };
                    if rate_window.elapsed() >= Duration::from_secs(1) { rate_window = std::time::Instant::now(); count = 0; }
                    count += 1;
                    if count > 120 { break; }
                    let Ok(envelope) = serde_json::from_str::<Envelope>(&message) else {
                        if !send(&mut socket,ServerMessage::Error { v: VERSION, error: "Invalid message" }).await { break; }
                        continue;
                    };
                    if envelope.v != VERSION {
                        let _ = send(&mut socket,ServerMessage::Error { v: VERSION,error:"Unsupported protocol version" }).await;
                        break;
                    }
                    match envelope.message {
                        ClientMessage::Ping { c0 } => {
                            let s1 = app.now();
                            if !send(&mut socket,ServerMessage::Pong {v:VERSION,c0,s1,s2:app.now()}).await { break; }
                        }
                        ClientMessage::Ready { epoch, rev, ready } => {
                            if room.tx.send(Event::Ready { user:user.id.clone(),connection:connection.clone(),epoch,rev,ready }).await.is_err() { break; }
                        }
                        ClientMessage::Command { id, epoch, seen_rev, action } => {
                            let (reply, rx) = oneshot::channel();
                            if room.tx.send(Event::Command { user:user.id.clone(),connection:connection.clone(),command:Command{id:id.clone(),epoch,seen_rev,action},reply }).await.is_err() { break; }
                            let Ok(result) = rx.await else { break; };
                            let snapshot = room.snapshot.borrow().clone();
                            let response = match result {
                                Ok((epoch, rev)) => ServerMessage::Ack { v:VERSION,id:&id,epoch,rev },
                                Err(error) => ServerMessage::Reject { v:VERSION,id:&id,epoch:snapshot.epoch,rev:snapshot.rev,error },
                            };
                            if !send(&mut socket,response).await { break; }
                        }
                        ClientMessage::Chat { text } => {
                            match super::tools::message(&app, &room_id, &user, text).await {
                                Ok(event) => { let _ = room.activity.send(event); }
                                Err(error) => { if !send(&mut socket, ServerMessage::Error { v: VERSION, error: &error.1 }).await { break; } }
                            }
                        }
                        ClientMessage::Reaction { emoji } => {
                            match super::tools::reaction(&app, &room_id, &user, emoji).await {
                                Ok(event) => { let _ = room.activity.send(event); }
                                Err(error) => { if !send(&mut socket, ServerMessage::Error { v: VERSION, error: &error.1 }).await { break; } }
                            }
                        }
                        ClientMessage::Presence { typing, away } => {
                            let _ = room.activity.send(RoomActivity::Presence { user_id: user.id.clone(), name: user.name.clone(), typing, away });
                        }
                        ClientMessage::Read { message_id } => {
                            match super::tools::mark_read(&app, &room_id, &user, message_id).await {
                                Ok(event) => { let _ = room.activity.send(event); }
                                Err(error) => { if !send(&mut socket, ServerMessage::Error { v: VERSION, error: &error.1 }).await { break; } }
                            }
                        }
                        ClientMessage::Signal { to, data } => {
                            if data.len() > 12 * 1024 || to.as_ref().is_some_and(|to| to.len() > 64) {
                                if !send(&mut socket, ServerMessage::Error { v: VERSION, error: "Call signal too large" }).await { break; }
                                continue;
                            }
                            let _ = room.activity.send(RoomActivity::Signal { user_id: user.id.clone(), from: connection.clone(), to, data });
                        }
                    }
                }
            }
        }
    }
    let _ = room
        .tx
        .send(Event::Leave {
            user: user.id,
            connection,
        })
        .await;
}
