use sqlx::{
    SqlitePool,
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous},
};
use std::{collections::HashSet, path::Path, time::Duration};

pub async fn open(data: &Path) -> anyhow::Result<SqlitePool> {
    let options = SqliteConnectOptions::new()
        .filename(data.join("moviedate.db"))
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        // WAL with NORMAL sync stays consistent after crashes and avoids an
        // fsync on every small write (chat, checkpoints, presence).
        .synchronous(SqliteSynchronous::Normal)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(5));
    let pool = SqlitePoolOptions::new()
        // WAL lets readers run in parallel with the single writer.
        .max_connections(8)
        .connect_with(options)
        .await?;
    sqlx::migrate!("../../migrations").run(&pool).await?;
    Ok(pool)
}

pub async fn recover(db: &SqlitePool, data: &Path) -> anyhow::Result<()> {
    sqlx::query("UPDATE jobs SET stage='failed', error='Server restarted during import. Please try again.' WHERE stage IN ('queued','receiving','probing','preparing') AND NOT (resumable=1 AND stage IN ('queued','receiving'))")
        .execute(db).await?;
    sqlx::query("DELETE FROM rooms WHERE expires_at <= unixepoch()")
        .execute(db)
        .await?;
    sqlx::query("DELETE FROM sessions WHERE expires_at <= unixepoch()")
        .execute(db)
        .await?;
    let preserved = recover_uploads(db, data).await?;
    let mut tmp = tokio::fs::read_dir(data.join("tmp")).await?;
    while let Some(entry) = tmp.next_entry().await? {
        if entry.file_type().await?.is_file()
            && !preserved.contains(entry.file_name().to_string_lossy().as_ref())
        {
            tokio::fs::remove_file(entry.path()).await?;
        }
    }
    let mut files = tokio::fs::read_dir(data.join("media")).await?;
    while let Some(entry) = files.next_entry().await? {
        let name = entry.file_name().to_string_lossy().into_owned();
        if let Some((id, suffix)) = name.split_once('.')
            && uuid::Uuid::parse_str(id).is_ok()
        {
            let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM media WHERE id=?)")
                .bind(id)
                .fetch_one(db)
                .await?;
            let extra_exists = if let Some((track_id, _extension)) = suffix.split_once('.') {
                sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM media_tracks WHERE id=? AND media_id=? AND ready=1)").bind(track_id).bind(id).fetch_one(db).await?
            } else {
                true
            };
            if (!exists || !extra_exists) && entry.file_type().await?.is_file() {
                tokio::fs::remove_file(entry.path()).await?;
            }
        }
    }
    Ok(())
}

async fn recover_uploads(db: &SqlitePool, data: &Path) -> anyhow::Result<HashSet<String>> {
    let jobs: Vec<(String, i64)> = sqlx::query_as(
        "SELECT id,received FROM jobs WHERE resumable=1 AND stage IN ('queued','receiving')",
    )
    .fetch_all(db)
    .await?;
    let mut preserved = HashSet::new();
    for (id, received) in jobs {
        let name = format!("{id}.part");
        let path = data.join("tmp").join(&name);
        match tokio::fs::OpenOptions::new().write(true).open(path).await {
            Ok(file) if file.metadata().await?.len() >= received as u64 => {
                file.set_len(received as u64).await?;
                preserved.insert(name);
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound && received == 0 => {}
            _ => {
                sqlx::query("UPDATE jobs SET stage='failed',error='Partial upload data is missing. Start a new upload.' WHERE id=?")
                    .bind(id).execute(db).await?;
            }
        }
    }
    Ok(preserved)
}
