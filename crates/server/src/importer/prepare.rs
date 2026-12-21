use super::{
    jobs::Job,
    persist::{deduplicate, persist},
    probe::{identify, probe},
    rendition::rendition,
    transfer::{cancellable, stage, temp},
};
use crate::App;
use std::time::Duration;
use tokio_util::sync::CancellationToken;

pub(super) async fn prepare(
    app: &App,
    job: &Job,
    token: &CancellationToken,
    bytes: u64,
    hash: String,
) -> anyhow::Result<()> {
    stage(app, &job.id, "probing").await?;
    if deduplicate(app, job, token, &hash).await? {
        return Ok(());
    }
    let input = temp(app, &job.id, "part");
    let (format, mp4, metadata) = cancellable(token, Duration::from_secs(60), async {
        let (format, mp4) = identify(&input).await?;
        let metadata = probe(&input, format).await?;
        Ok((format, mp4, metadata))
    })
    .await?;
    stage(app, &job.id, "preparing").await?;
    let prepared = cancellable(
        token,
        Duration::from_secs(5400),
        rendition(app, job, bytes, format, mp4, &metadata),
    )
    .await?;
    // Once persistence begins, cancellation is serialized by the import lock.
    // This avoids interrupting file renames or SQLite's final commit.
    persist(app, job, token, bytes, &hash, prepared).await
}
