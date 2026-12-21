use super::{START_DELAY_MS, Timeline};
use moviedate_protocol::{Participant, Phase};

impl Timeline {
    pub fn join(&mut self, user: String, name: String, connection: String, now: f64) {
        let connections = self.connections.entry(user.clone()).or_default();
        connections.insert(connection, false);
        if !self.state.participants.iter().any(|p| p.id == user) {
            self.state.participants.push(Participant {
                id: user.clone(),
                name,
                ready: false,
            });
        }
        self.refresh_readiness(&user);
        self.reconcile(now, START_DELAY_MS);
    }

    pub fn is_connection(&self, user: &str, connection: &str) -> bool {
        self.connections
            .get(user)
            .is_some_and(|connections| connections.contains_key(connection))
    }

    pub fn leave(&mut self, user: &str, connection: &str, now: f64) {
        let Some(connections) = self.connections.get_mut(user) else {
            return;
        };
        if connections.remove(connection).is_none() {
            return;
        }
        if connections.is_empty() {
            self.connections.remove(user);
            self.state
                .participants
                .retain(|participant| participant.id != user);
        } else {
            self.refresh_readiness(user);
        }
        self.reconcile_departure(now);
    }

    pub fn remove_user(&mut self, user: &str, now: f64) {
        self.connections.remove(user);
        self.state
            .participants
            .retain(|participant| participant.id != user);
        self.reconcile_departure(now);
    }

    fn reconcile_departure(&mut self, now: f64) {
        if self.state.participants.is_empty()
            && self.state.media_id.is_some()
            && self.state.phase != Phase::Ended
        {
            self.state.intent = false;
            self.transition(Phase::Paused, self.position(now), now);
        } else {
            self.reconcile(now, START_DELAY_MS);
        }
    }

    pub fn ready(
        &mut self,
        user: &str,
        connection: &str,
        epoch: u64,
        rev: u64,
        ready: bool,
        now: f64,
    ) {
        if epoch != self.state.epoch || rev != self.state.rev {
            return;
        }
        let Some(connection_ready) = self
            .connections
            .get_mut(user)
            .and_then(|connections| connections.get_mut(connection))
        else {
            return;
        };
        *connection_ready = ready;
        self.refresh_readiness(user);
        if self.state.phase == Phase::Loading && self.can_play() && !self.state.intent {
            self.transition(Phase::Paused, self.position(now), now);
        }
        self.reconcile(now, START_DELAY_MS);
    }

    // Each authenticated account occupies one seat. An additional tab must not
    // invalidate the connection or readiness of an already active viewer.
    fn refresh_readiness(&mut self, user: &str) {
        let ready = self
            .connections
            .get(user)
            .is_some_and(|connections| connections.values().any(|ready| *ready));
        if let Some(participant) = self.state.participants.iter_mut().find(|p| p.id == user) {
            participant.ready = ready;
        }
    }

    pub(super) fn reset_readiness(&mut self) {
        for connections in self.connections.values_mut() {
            for ready in connections.values_mut() {
                *ready = false;
            }
        }
        for participant in &mut self.state.participants {
            participant.ready = false;
        }
    }
}
