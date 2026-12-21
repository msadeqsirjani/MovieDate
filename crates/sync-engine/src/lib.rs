mod commands;
mod connections;
#[cfg(test)]
mod tests;

use moviedate_protocol::{Phase, Snapshot, VERSION};
use std::collections::{HashMap, VecDeque};

const START_DELAY_MS: f64 = 250.0;

#[derive(Clone)]
pub struct Timeline {
    pub state: Snapshot,
    connections: HashMap<String, HashMap<String, bool>>,
    commands: VecDeque<(String, String)>,
}

impl Timeline {
    pub fn new(
        media_id: Option<String>,
        duration_ms: f64,
        position_ms: f64,
        epoch: u64,
        rev: u64,
        pause_on_buffer: bool,
    ) -> Self {
        Self {
            state: Snapshot {
                v: VERSION,
                epoch,
                rev,
                phase: if media_id.is_some() {
                    Phase::Paused
                } else {
                    Phase::Idle
                },
                media_id,
                duration_ms,
                anchor_ms: position_ms.clamp(0.0, duration_ms),
                anchor_server_ms: 0.0,
                rate: 1.0,
                intent: false,
                participants: Vec::new(),
                pause_on_buffer,
            },
            connections: HashMap::new(),
            commands: VecDeque::new(),
        }
    }

    pub fn position(&self, now: f64) -> f64 {
        let state = &self.state;
        let elapsed = if state.phase == Phase::Playing {
            (now - state.anchor_server_ms).max(0.0) * state.rate
        } else {
            0.0
        };
        (state.anchor_ms + elapsed).clamp(0.0, state.duration_ms)
    }

    fn transition(&mut self, phase: Phase, position: f64, time: f64) {
        self.state.phase = phase;
        self.state.anchor_ms = position;
        self.state.anchor_server_ms = time;
        self.state.rev += 1;
    }

    fn can_play(&self) -> bool {
        let ready = self.state.participants.iter().filter(|p| p.ready).count();
        if self.state.pause_on_buffer {
            ready == 2
        } else {
            ready > 0
        }
    }

    fn reconcile(&mut self, now: f64, delay: f64) {
        if self.state.media_id.is_none() || !self.state.intent {
            return;
        }
        if self.can_play() {
            if self.state.phase != Phase::Playing {
                self.transition(Phase::Playing, self.position(now), now + delay);
            }
        } else if self.state.phase != Phase::Buffering {
            self.transition(Phase::Buffering, self.position(now), now);
        }
    }

    pub fn select(&mut self, media: String, duration: f64, position: f64, now: f64) {
        self.state.media_id = Some(media);
        self.state.duration_ms = duration;
        self.state.epoch += 1;
        self.state.rate = 1.0;
        self.state.intent = false;
        self.commands.clear();
        self.reset_readiness();
        self.transition(Phase::Loading, position.clamp(0.0, duration), now);
    }

    pub fn clear_media(&mut self, now: f64) {
        self.state.media_id = None;
        self.state.duration_ms = 0.0;
        self.state.epoch += 1;
        self.state.rate = 1.0;
        self.state.intent = false;
        self.commands.clear();
        self.reset_readiness();
        self.transition(Phase::Idle, 0.0, now);
    }

    pub fn tick(&mut self, now: f64) {
        if self.state.phase == Phase::Playing && self.position(now) >= self.state.duration_ms {
            self.state.intent = false;
            self.transition(Phase::Ended, self.state.duration_ms, now);
        }
    }
}
