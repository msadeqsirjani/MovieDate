use moviedate_protocol::{Action, Command};
use moviedate_sync_engine::Timeline;
use std::time::Instant;

fn main() {
    let mut timeline = Timeline::new(Some("sample".into()), 7_200_000.0, 0.0, 1, 0, true);
    timeline.join("a".into(), "Alex".into(), "a-connection".into(), 0.0);
    timeline.join("b".into(), "Jamie".into(), "b-connection".into(), 0.0);
    timeline.ready("a", "a-connection", 1, 0, true, 0.0);
    timeline.ready("b", "b-connection", 1, 0, true, 0.0);
    let mut times = Vec::with_capacity(100_000);
    for index in 0usize..100_000 {
        let command = Command {
            id: index.to_string(),
            epoch: 1,
            seen_rev: timeline.state.rev,
            action: Action::Rate {
                rate: if index.is_multiple_of(2) { 1.25 } else { 1.0 },
            },
        };
        let start = Instant::now();
        timeline
            .command("a", "a-connection", command, index as f64)
            .unwrap();
        times.push(start.elapsed().as_nanos());
    }
    times.sort_unstable();
    println!(
        "State-machine command latency (100,000 rate commands): median {:.3} µs, p95 {:.3} µs",
        times[times.len() / 2] as f64 / 1000.0,
        times[times.len() * 95 / 100] as f64 / 1000.0
    );
}
