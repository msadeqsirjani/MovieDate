use super::{START_DELAY_MS, Timeline};
use moviedate_protocol::{Action, Command, Phase};

impl Timeline {
    pub fn command(
        &mut self,
        user: &str,
        connection: &str,
        command: Command,
        now: f64,
    ) -> Result<(), &'static str> {
        let Command {
            id,
            epoch,
            seen_rev,
            action,
        } = command;
        if !self.is_connection(user, connection) {
            return Err("Your connection is no longer active. Rejoin the date.");
        }
        if epoch != self.state.epoch {
            return Err("Movie changed");
        }
        if id.is_empty() || id.len() > 100 {
            return Err("Invalid command ID");
        }
        if self
            .commands
            .iter()
            .any(|(uid, cid)| uid == user && cid == &id)
        {
            return Ok(());
        }
        if seen_rev > self.state.rev {
            return Err("Invalid revision");
        }
        if let Action::BufferPolicy { pause } = action {
            self.state.pause_on_buffer = pause;
            self.state.rev += 1;
            self.reconcile(now, START_DELAY_MS);
        } else {
            if self.state.media_id.is_none() {
                return Err("Choose a movie first");
            }
            let position = self.position(now);
            match action {
                Action::Play | Action::Countdown => {
                    if self.state.phase == Phase::Playing {
                        self.remember_command(user, &id);
                        return Ok(());
                    }
                    self.state.intent = true;
                    let position = if position >= self.state.duration_ms {
                        0.0
                    } else {
                        position
                    };
                    self.transition(Phase::Buffering, position, now);
                    self.reconcile(
                        now,
                        if matches!(action, Action::Countdown) {
                            3000.0
                        } else {
                            START_DELAY_MS
                        },
                    );
                }
                Action::Pause => {
                    self.state.intent = false;
                    self.transition(Phase::Paused, position, now);
                }
                Action::Seek { position_ms } => {
                    if !position_ms.is_finite() {
                        return Err("Invalid position");
                    }
                    self.reset_readiness();
                    self.transition(
                        if self.state.intent {
                            Phase::Buffering
                        } else {
                            Phase::Loading
                        },
                        position_ms.clamp(0.0, self.state.duration_ms),
                        now,
                    );
                }
                Action::Rate { rate } => {
                    if !rate.is_finite() || !(0.5..=2.0).contains(&rate) {
                        return Err("Invalid playback speed");
                    }
                    self.state.rate = rate;
                    self.transition(
                        self.state.phase,
                        position,
                        now.max(self.state.anchor_server_ms),
                    );
                }
                Action::End => {
                    self.state.intent = false;
                    self.transition(Phase::Ended, position, now);
                }
                Action::BufferPolicy { .. } => unreachable!(),
            }
        }
        self.remember_command(user, &id);
        Ok(())
    }

    fn remember_command(&mut self, user: &str, id: &str) {
        self.commands.push_back((user.to_owned(), id.to_owned()));
        if self.commands.len() > 256 {
            self.commands.pop_front();
        }
    }
}
