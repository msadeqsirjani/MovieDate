use super::{
    jobs::{Job, job, remaining},
    prepare::prepare,
    transfer::{finish, temp, worker},
};
use crate::{ApiError, ApiResult, App, auth};
use axum::{
    Json,
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio_util::sync::CancellationToken;

const MAX_CHUNK: u64 = 4 * 1024 * 1024;

fn offset(headers: &HeaderMap) -> ApiResult<u64> {
    headers
        .get("upload-offset")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse().ok())
        .ok_or_else(|| ApiError::bad("A valid Upload-Offset header is required."))
}
fn resumable(record: &Job) -> ApiResult<()> {
    if !record.resumable || !matches!(record.stage.as_str(), "queued" | "receiving") {
        return Err(ApiError::conflict("This upload cannot accept more data."));
    }
    Ok(())
}
async fn token(app: &App, id: &str) -> ApiResult<CancellationToken> {
    app.cancellations
        .lock()
        .await
        .get(id)
        .cloned()
        .ok_or_else(|| ApiError::conflict("Upload is no longer available."))
}

pub async fn chunk(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Body,
) -> ApiResult<Json<Job>> {
    let user = auth::user(&app, &headers).await?;
    let offset = offset(&headers)?;
    let length = headers
        .get("upload-length")
        .or_else(|| headers.get(axum::http::header::CONTENT_LENGTH))
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok())
        .ok_or_else(|| ApiError::bad("Chunk length is required."))?;
    if length == 0 || length > MAX_CHUNK {
        return Err(ApiError(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Upload chunks must be at most 4 MiB.".into(),
        ));
    }
    let _lock = app.resumable_upload.lock().await;
    let record = job(&app, &user.id, &id).await?;
    resumable(&record)?;
    if offset != record.received as u64 {
        return Err(ApiError::conflict(
            "Upload offset changed. Resume from the server's received byte count.",
        ));
    }
    let end = offset
        .checked_add(length)
        .ok_or_else(|| ApiError::bad("Invalid upload offset."))?;
    if end > record.total.unwrap_or(0) as u64
        || end
            > remaining(&app, &user.id)
                .await
                .map_err(ApiError::internal)?
                .min(app.max_bytes)
    {
        return Err(ApiError(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Upload exceeds the declared size or quota.".into(),
        ));
    }
    let token = token(&app, &id).await?;
    let _permit = worker(&app, &token).await.map_err(ApiError::internal)?;
    let path = temp(&app, &id, "part");
    let mut file = tokio::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(&path)
        .await?;
    if file.metadata().await?.len() < offset {
        return Err(ApiError::conflict("Partial upload data is missing."));
    }
    file.set_len(offset).await?;
    file.seek(std::io::SeekFrom::Start(offset)).await?;
    let result = append(&mut file, body, length, &token).await;
    if let Err(error) = result {
        file.set_len(offset).await?;
        return Err(error);
    }
    file.sync_data().await?;
    let updated=sqlx::query("UPDATE jobs SET stage='receiving',received=? WHERE id=? AND received=? AND stage IN ('queued','receiving')")
        .bind(end as i64).bind(&id).bind(offset as i64).execute(&app.db).await?;
    if updated.rows_affected() != 1 {
        return Err(ApiError::conflict("Upload was cancelled."));
    }
    Ok(Json(job(&app, &user.id, &id).await?))
}

async fn append(
    file: &mut tokio::fs::File,
    body: Body,
    length: u64,
    token: &CancellationToken,
) -> ApiResult<()> {
    let mut stream = body.into_data_stream();
    let mut received = 0u64;
    loop {
        let next = tokio::select! {
            _=token.cancelled()=>return Err(ApiError::conflict("Upload cancelled.")),
            result=tokio::time::timeout(Duration::from_secs(30),stream.next())=>result.map_err(|_|ApiError::bad("Upload chunk timed out."))?,
        };
        let Some(chunk) = next else { break };
        let chunk = chunk.map_err(|_| ApiError::bad("Upload chunk was interrupted."))?;
        received += chunk.len() as u64;
        if received > length {
            return Err(ApiError::bad("Chunk exceeds its declared length."));
        }
        file.write_all(&chunk).await?;
    }
    if received != length {
        return Err(ApiError::bad("Incomplete upload chunk."));
    }
    Ok(())
}

pub async fn complete(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<Json<Job>> {
    let user = auth::user(&app, &headers).await?;
    let lock = app.resumable_upload.lock().await;
    let record = job(&app, &user.id, &id).await?;
    if record.resumable
        && matches!(
            record.stage.as_str(),
            "probing" | "preparing" | "ready" | "failed" | "cancelled"
        )
    {
        return Ok(Json(record));
    }
    resumable(&record)?;
    if Some(record.received) != record.total || record.received == 0 {
        return Err(ApiError::conflict("Finish uploading every chunk first."));
    }
    let token = token(&app, &id).await?;
    let result = sqlx::query(
        "UPDATE jobs SET stage='probing' WHERE id=? AND stage='receiving' AND received=total",
    )
    .bind(&id)
    .execute(&app.db)
    .await?;
    if result.rows_affected() != 1 {
        return Err(ApiError::conflict("Upload is no longer available."));
    }
    let app_clone = app.clone();
    let task = tokio::spawn(async move {
        let result = finalize(&app_clone, &record, &token).await;
        finish(&app_clone, &record, &token, result).await;
    });
    drop(lock);
    task.await.map_err(ApiError::internal)?;
    Ok(Json(job(&app, &user.id, &id).await?))
}
async fn finalize(app: &App, record: &Job, token: &CancellationToken) -> anyhow::Result<()> {
    let _worker = worker(app, token).await?;
    let mut file = tokio::fs::File::open(temp(app, &record.id, "part")).await?;
    let mut digest = Sha256::new();
    let mut buffer = vec![0u8; 128 * 1024];
    let mut bytes = 0u64;
    loop {
        let size = tokio::select! { _=token.cancelled()=>anyhow::bail!("Upload cancelled"), result=file.read(&mut buffer)=>result? };
        if size == 0 {
            break;
        }
        bytes += size as u64;
        digest.update(&buffer[..size]);
    }
    anyhow::ensure!(bytes == record.received as u64, "Incomplete uploaded file");
    prepare(app, record, token, bytes, hex::encode(digest.finalize())).await
}
