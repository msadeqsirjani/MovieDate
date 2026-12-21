use super::{
    jobs::{Job, remaining},
    rendition::Prepared,
    transfer::temp,
};
use crate::{App, media};
use anyhow::bail;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

pub(super) async fn deduplicate(
    app: &App,
    job: &Job,
    token: &CancellationToken,
    hash: &str,
) -> anyhow::Result<bool> {
    let _guard = app.import_lock.lock().await;
    if token.is_cancelled() {
        bail!("Import cancelled");
    }
    if let Some(existing) = media::find_by_hash(app, &job.owner, hash)
        .await
        .map_err(|_| anyhow::anyhow!("Unable to check your library"))?
    {
        sqlx::query("UPDATE jobs SET stage='ready',media_id=? WHERE id=?")
            .bind(existing.id)
            .bind(&job.id)
            .execute(&app.db)
            .await?;
        return Ok(true);
    }
    Ok(false)
}

pub(super) async fn persist(
    app: &App,
    job: &Job,
    token: &CancellationToken,
    bytes: u64,
    hash: &str,
    prepared: Prepared,
) -> anyhow::Result<()> {
    let _guard = app.import_lock.lock().await;
    if token.is_cancelled() {
        bail!("Import cancelled");
    }
    if bytes + prepared.playable_bytes + prepared.caption_bytes > remaining(app, &job.owner).await?
    {
        bail!("Storage quota exceeded");
    }
    let id = Uuid::new_v4().to_string();
    let original_path = app.data.join("media").join(format!("{id}.original"));
    let playable_path = app.data.join("media").join(format!("{id}.mp4"));
    let caption_path = app.data.join("media").join(format!("{id}.vtt"));
    let result = async {
        tokio::fs::rename(temp(app,&job.id,"part"),&original_path).await?;
        if prepared.playable_bytes > 0 {
            tokio::fs::rename(temp(app,&job.id,"mp4"),&playable_path).await?;
        }
        if prepared.caption_bytes > 0 {
            tokio::fs::rename(temp(app,&job.id,"vtt"),&caption_path).await?;
        }
        let mut tx = app.db.begin().await?;
        sqlx::query("INSERT INTO media(id,owner,title,source,hash,original_bytes,playable_bytes,duration_ms,codecs,has_captions,caption_bytes) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
            .bind(&id)
            .bind(&job.owner)
            .bind(&job.title)
            .bind(&job.source)
            .bind(hash)
            .bind(bytes as i64)
            .bind(prepared.playable_bytes as i64)
            .bind(prepared.duration_ms)
            .bind(&prepared.codecs)
            .bind(prepared.caption_bytes > 0)
            .bind(prepared.caption_bytes as i64)
            .execute(&mut *tx).await?;
        sqlx::query("UPDATE jobs SET stage='ready',media_id=? WHERE id=?")
            .bind(&id).bind(&job.id).execute(&mut *tx).await?;
        tx.commit().await?;
        Ok::<(),anyhow::Error>(())
    }.await;
    if result.is_err() {
        for path in [original_path, playable_path, caption_path] {
            let _ = tokio::fs::remove_file(path).await;
        }
    }
    result
}
