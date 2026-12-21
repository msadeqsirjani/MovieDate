use super::*;
use moviedate_protocol::{Action, Command};

fn request(id: &str, epoch: u64, seen_rev: u64, action: Action) -> Command {
    Command {
        id: id.to_owned(),
        epoch,
        seen_rev,
        action,
    }
}

#[test]
fn readiness_seek_pause_and_deduplication() {
    let mut room = Timeline::new(Some("film".into()), 100_000.0, 0.0, 1, 0, true);
    room.join("a".into(), "A".into(), "1".into(), 0.0);
    room.join("b".into(), "B".into(), "2".into(), 0.0);
    room.ready("a", "1", 1, 0, true, 0.0);
    room.command("a", "1", request("play", 1, 0, Action::Play), 0.0)
        .unwrap();
    assert_eq!(room.state.phase, Phase::Buffering);
    room.ready("b", "2", 1, room.state.rev, true, 0.0);
    assert_eq!(room.state.phase, Phase::Playing);
    assert_eq!(room.position(1250.0), 1000.0);
    let rev = room.state.rev;
    room.command(
        "b",
        "2",
        request(
            "seek",
            1,
            rev,
            Action::Seek {
                position_ms: 42_000.0,
            },
        ),
        1250.0,
    )
    .unwrap();
    assert_eq!(room.state.phase, Phase::Buffering);
    assert_eq!(room.position(1500.0), 42_000.0);
    room.command(
        "a",
        "1",
        request("pause", 1, room.state.rev, Action::Pause),
        1500.0,
    )
    .unwrap();
    let rev = room.state.rev;
    room.ready("a", "1", 1, rev, true, 1600.0);
    room.ready("b", "2", 1, rev, true, 1600.0);
    assert_eq!(room.state.phase, Phase::Paused);
    room.command("a", "1", request("pause", 1, rev, Action::Pause), 1700.0)
        .unwrap();
    assert_eq!(room.state.rev, rev);
    assert!(
        room.command("a", "1", request("stale", 0, rev, Action::Play), 1700.0)
            .is_err()
    );
}

#[test]
fn simultaneous_tabs_keep_each_unique_account_ready_and_authorized() {
    let mut room = Timeline::new(Some("film".into()), 100_000.0, 0.0, 1, 0, true);
    room.join("a".into(), "A".into(), "tab-one".into(), 0.0);
    room.join("b".into(), "B".into(), "partner".into(), 0.0);
    room.ready("a", "tab-one", 1, 0, true, 0.0);
    room.ready("b", "partner", 1, 0, true, 0.0);
    room.command("a", "tab-one", request("play", 1, 0, Action::Play), 0.0)
        .unwrap();
    assert_eq!(room.state.phase, Phase::Playing);
    room.join("a".into(), "A".into(), "tab-two".into(), 500.0);
    assert_eq!(room.state.participants.len(), 2);
    assert_eq!(room.state.phase, Phase::Playing);
    room.ready("a", "tab-two", 1, room.state.rev, false, 600.0);
    assert_eq!(room.state.phase, Phase::Playing);
    room.command(
        "a",
        "tab-one",
        request("pause", 1, room.state.rev, Action::Pause),
        700.0,
    )
    .unwrap();
    room.command(
        "a",
        "tab-two",
        request("play-again", 1, room.state.rev, Action::Play),
        800.0,
    )
    .unwrap();
    assert_eq!(room.state.phase, Phase::Playing);
    room.ready("a", "tab-two", 1, room.state.rev, true, 900.0);
    room.leave("a", "tab-one", 1000.0);
    assert_eq!(room.state.phase, Phase::Playing);
    room.leave("a", "tab-two", 1100.0);
    assert_eq!(room.state.phase, Phase::Buffering);
    assert_eq!(room.state.participants.len(), 1);
}

#[test]
fn explicit_settings_and_end_accept_a_recent_revision_in_the_same_movie() {
    let mut room = Timeline::new(Some("film".into()), 100_000.0, 0.0, 1, 0, true);
    room.join("a".into(), "A".into(), "tab".into(), 0.0);
    room.command("a", "tab", request("play", 1, 0, Action::Play), 0.0)
        .unwrap();
    room.command(
        "a",
        "tab",
        request("setting", 1, 0, Action::BufferPolicy { pause: false }),
        1.0,
    )
    .unwrap();
    assert!(!room.state.pause_on_buffer);
    room.command("a", "tab", request("end", 1, 0, Action::End), 2.0)
        .unwrap();
    assert_eq!(room.state.phase, Phase::Ended);
}
