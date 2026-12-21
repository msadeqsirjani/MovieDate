use super::jobs::Job;
use crate::App;
use anyhow::{Context, anyhow, bail};
use futures_util::{Stream, StreamExt};
use sha2::{Digest, Sha256};
use std::{
    future::Future,
    path::PathBuf,
    time::{Duration, Instant},
};
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;

pub(super) fn temp(app: &App, id: &str, ext: &str) -> PathBuf {
    app.data.join("tmp").join(format!("{id}.{ext}"))
}
pub(super) async fn claim(app: &App, id: &str) -> anyhow::Result<()> {
    let result = sqlx::query("UPDATE jobs SET stage='receiving' WHERE id=? AND stage='queued'")
        .bind(id)
        .execute(&app.db)
        .await?;
    if result.rows_affected() != 1 {
        bail!("Job is no longer queued");
    }
    Ok(())
}
pub(super) async fn stage(app: &App, id: &str, name: &str) -> anyhow::Result<()> {
    let result = sqlx::query(
        "UPDATE jobs SET stage=? WHERE id=? AND stage IN ('receiving','probing','preparing')",
    )
    .bind(name)
    .bind(id)
    .execute(&app.db)
    .await?;
    if result.rows_affected() != 1 {
        bail!("Job cancelled");
    }
    Ok(())
}

pub(super) async fn finish(
    app: &App,
    job: &Job,
    token: &CancellationToken,
    result: anyhow::Result<()>,
) {
    if let Err(error) = result {
        let message = if token.is_cancelled() {
            "Import cancelled".to_owned()
        } else {
            error.to_string().chars().take(300).collect()
        };
        let stage = if token.is_cancelled() {
            "cancelled"
        } else {
            "failed"
        };
        if let Err(error) = sqlx::query(
            "UPDATE jobs SET stage=?,error=? WHERE id=? AND stage NOT IN ('ready','cancelled')",
        )
        .bind(stage)
        .bind(message)
        .bind(&job.id)
        .execute(&app.db)
        .await
        {
            tracing::warn!(%error,"job status update failed");
        }
    }
    for extension in ["part", "mp4", "vtt"] {
        let _ = tokio::fs::remove_file(temp(app, &job.id, extension)).await;
    }
    app.cancellations.lock().await.remove(&job.id);
}

pub(super) async fn receive<S, E>(
    app: &App,
    job: &Job,
    token: &CancellationToken,
    stream: S,
    limit: u64,
    total: Option<u64>,
) -> anyhow::Result<(u64, String)>
where
    S: Stream<Item = Result<axum::body::Bytes, E>>,
    E: std::fmt::Display,
{
    if total.is_some_and(|size| size == 0 || size > limit) {
        bail!("File exceeds the configured import limit");
    }
    sqlx::query("UPDATE jobs SET total=? WHERE id=?")
        .bind(total.map(|v| v as i64))
        .bind(&job.id)
        .execute(&app.db)
        .await?;
    let mut file = tokio::fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(temp(app, &job.id, "part"))
        .await
        .context("Cannot create temporary media file")?;
    let mut digest = Sha256::new();
    let mut received = 0u64;
    let mut last = Instant::now();
    let mut speed_window = Instant::now();
    let mut speed_bytes = 0;
    futures_util::pin_mut!(stream);
    loop {
        let next = tokio::select! {
            _ = token.cancelled() => bail!("Import cancelled"),
            next = tokio::time::timeout(Duration::from_secs(30),stream.next()) => next.map_err(|_|anyhow!("The transfer stalled"))?,
        };
        let Some(chunk) = next else {
            break;
        };
        let chunk = chunk.map_err(|_| anyhow!("The transfer was interrupted"))?;
        received = received
            .checked_add(chunk.len() as u64)
            .ok_or_else(|| anyhow!("File too large"))?;
        if received > limit || total.is_some_and(|v| received > v) {
            bail!("File exceeds the configured import limit or declared size");
        }
        file.write_all(&chunk)
            .await
            .context("Unable to write media. Check disk space.")?;
        digest.update(&chunk);
        if speed_window.elapsed() >= Duration::from_secs(60) {
            if received - speed_bytes < 60 * 1024 {
                bail!("Transfer speed fell below 1 KiB/s");
            }
            speed_bytes = received;
            speed_window = Instant::now();
        }
        if last.elapsed() >= Duration::from_millis(500) {
            sqlx::query("UPDATE jobs SET received=? WHERE id=?")
                .bind(received as i64)
                .bind(&job.id)
                .execute(&app.db)
                .await?;
            last = Instant::now();
        }
    }
    if received == 0 || total.is_some_and(|expected| expected != received) {
        bail!("The file is empty or the transfer was incomplete");
    }
    file.sync_all().await?;
    sqlx::query("UPDATE jobs SET received=?, total=COALESCE(total,?) WHERE id=?")
        .bind(received as i64)
        .bind(received as i64)
        .bind(&job.id)
        .execute(&app.db)
        .await?;
    Ok((received, hex::encode(digest.finalize())))
}

pub(super) async fn cancellable<T>(
    token: &CancellationToken,
    limit: Duration,
    operation: impl Future<Output = anyhow::Result<T>>,
) -> anyhow::Result<T> {
    tokio::select! {
        _ = token.cancelled() => Err(anyhow!("Import cancelled")),
        result = tokio::time::timeout(limit, operation) => result.unwrap_or_else(|_| Err(anyhow!("Import timed out"))),
    }
}

pub(super) async fn worker(
    app: &App,
    token: &CancellationToken,
) -> anyhow::Result<tokio::sync::OwnedSemaphorePermit> {
    cancellable(token, Duration::from_secs(7200), async {
        Ok(app.workers.clone().acquire_owned().await?)
    })
    .await
}
