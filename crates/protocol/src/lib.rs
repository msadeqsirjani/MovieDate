use serde::{Deserialize, Serialize};

pub const VERSION: u8 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Idle,
    Loading,
    Paused,
    Playing,
    Buffering,
    Ended,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Participant {
    pub id: String,
    pub name: String,
    pub ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Snapshot {
    pub v: u8,
    pub epoch: u64,
    pub rev: u64,
    pub phase: Phase,
    pub media_id: Option<String>,
    pub duration_ms: f64,
    pub anchor_ms: f64,
    pub anchor_server_ms: f64,
    pub rate: f64,
    pub intent: bool,
    pub participants: Vec<Participant>,
    pub pause_on_buffer: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub id: String,
    pub user_id: String,
    pub name: String,
    pub text: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RoomActivity {
    Chat {
        message: ChatMessage,
    },
    Reaction {
        user_id: String,
        name: String,
        emoji: String,
    },
    Presence {
        user_id: String,
        name: String,
        typing: bool,
        away: bool,
    },
    Read {
        user_id: String,
        message_id: String,
    },
    Signal {
        user_id: String,
        from: String,
        to: Option<String>,
        data: String,
    },
}

impl RoomActivity {
    /// Whether a connection should receive this event. Signals reach only
    /// the addressed connection, or every other connection when broadcast.
    pub fn delivers_to(&self, connection: &str) -> bool {
        match self {
            RoomActivity::Signal { from, to, .. } => {
                from != connection && to.as_deref().is_none_or(|to| to == connection)
            }
            _ => true,
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct Envelope {
    pub v: u8,
    #[serde(flatten)]
    pub message: ClientMessage,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientMessage {
    Ping {
        c0: f64,
    },
    Ready {
        epoch: u64,
        rev: u64,
        ready: bool,
    },
    Command {
        id: String,
        epoch: u64,
        seen_rev: u64,
        #[serde(flatten)]
        action: Action,
    },
    Chat {
        text: String,
    },
    Reaction {
        emoji: String,
    },
    Presence {
        typing: bool,
        away: bool,
    },
    Read {
        message_id: String,
    },
    Signal {
        to: Option<String>,
        data: String,
    },
}

#[derive(Debug, Clone)]
pub struct Command {
    pub id: String,
    pub epoch: u64,
    pub seen_rev: u64,
    pub action: Action,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Action {
    Play,
    Countdown,
    Pause,
    Seek { position_ms: f64 },
    Rate { rate: f64 },
    End,
    BufferPolicy { pause: bool },
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMessage<'a> {
    State {
        #[serde(flatten)]
        state: &'a Snapshot,
    },
    Pong {
        v: u8,
        c0: f64,
        s1: f64,
        s2: f64,
    },
    Ack {
        v: u8,
        id: &'a str,
        epoch: u64,
        rev: u64,
    },
    Reject {
        v: u8,
        id: &'a str,
        epoch: u64,
        rev: u64,
        error: &'a str,
    },
    Error {
        v: u8,
        error: &'a str,
    },
    Closed {
        v: u8,
    },
    SignedOut {
        v: u8,
    },
    Activity {
        v: u8,
        event: &'a RoomActivity,
    },
    Welcome {
        v: u8,
        connection: &'a str,
    },
}

#[cfg(test)]
mod tests {
    use super::RoomActivity;

    fn signal(from: &str, to: Option<&str>) -> RoomActivity {
        RoomActivity::Signal {
            user_id: "user".into(),
            from: from.into(),
            to: to.map(Into::into),
            data: "{}".into(),
        }
    }

    #[test]
    fn signals_skip_their_sender() {
        assert!(!signal("a", None).delivers_to("a"));
        assert!(signal("a", None).delivers_to("b"));
    }

    #[test]
    fn addressed_signals_reach_only_their_target() {
        assert!(signal("a", Some("b")).delivers_to("b"));
        assert!(!signal("a", Some("b")).delivers_to("c"));
    }
}
