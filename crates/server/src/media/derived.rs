//! Files derived from a prepared movie on demand: a poster frame, a seek
//! storyboard and a lower-resolution "data saver" rendition. Each uses a
//! single-suffix name so startup recovery keeps it while the movie exists.
use super::{accessible, delivery::stream_file, library::Media};
use crate::{ApiError, ApiResult, App, auth, importer};
use anyhow::{anyhow, bail};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
};
use serde_json::json;
use std::{path::PathBuf, process::Stdio, time::Duration};
use tokio::process::Command;

pub const STORYBOARD_COLUMNS: u32 = 10;
pub const STORYBOARD_TILES: u32 = 100;
const LOW_HEIGHT: u32 = 480;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Derived {
    Poster,
    Storyboard,
    Low,
}

impl Derived {
    pub(crate) const ALL: [Derived; 3] = [Derived::Poster, Derived::Storyboard, Derived::Low];
    pub(crate) fn extension(self) -> &'static str {
        match self {
            Derived::Poster => "jpg",
            Derived::Storyboard => "jpeg",
            Derived::Low => "480p",
        }
    }
    fn mime(self) -> &'static str {
        match self {
            Derived::Low => "video/mp4",
            _ => "image/jpeg",
        }
    }
    fn timeout(self) -> Duration {
        match self {
            Derived::Poster => Duration::from_secs(60),
            Derived::Storyboard => Duration::from_secs(900),
            Derived::Low => Duration::from_secs(5400),
        }
    }
}

fn path(app: &App, id: &str, kind: Derived) -> PathBuf {
    app.data
        .join("media")
        .join(format!("{id}.{}", kind.extension()))
}
fn source(app: &App, media: &Media) -> PathBuf {
    let extension = if media.playable_bytes > 0 {
        "mp4"
    } else {
        "original"
    };
    app.data
        .join("media")
        .join(format!("{}.{extension}", media.id))
}
fn key(id: &str, kind: Derived) -> String {
    format!("{id}:{}", kind.extension())
}

async fn run(
    pre_input: &[String],
    input: &PathBuf,
    args: &[String],
    output: &PathBuf,
    limit: Duration,
) -> anyhow::Result<()> {
    let status = tokio::time::timeout(
        limit,
        Command::new("ffmpeg")
            .kill_on_drop(true)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .args([
                "-nostdin",
                "-v",
                "error",
                "-y",
                "-protocol_whitelist",
                "file,pipe",
                "-threads",
                "1",
            ])
            .args(pre_input)
            .args(["-f", "mov", "-i"])
            .arg(input)
            .args(args)
            .arg(output)
            .status(),
    )
    .await
    .map_err(|_| anyhow!("Preparation timed out"))?
    .map_err(|_| anyhow!("FFmpeg is required on the server"))?;
    if !status.success() {
        bail!("FFmpeg could not prepare this file");
    }
    Ok(())
}

async fn generate(app: &App, media: &Media, kind: Derived) -> anyhow::Result<()> {
    let input = source(app, media);
    let temp = app
        .data
        .join("tmp")
        .join(format!("{}.{}", uuid::Uuid::new_v4(), kind.extension()));
    let seconds = (media.duration_ms / 1000.0).max(0.1);
    let budget = importer::remaining(app, &media.owner).await?;
    let strings = |items: &[&str]| {
        items
            .iter()
            .map(|item| (*item).to_owned())
            .collect::<Vec<_>>()
    };
    let result = match kind {
        Derived::Poster => {
            let at = format!("{:.2}", (seconds * 0.12).min(600.0));
            run(
                &strings(&["-ss", &at]),
                &input,
                &strings(&[
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=480:-2",
                    "-q:v",
                    "4",
                    "-f",
                    "image2",
                ]),
                &temp,
                kind.timeout(),
            )
            .await
        }
        Derived::Storyboard => {
            let filter = format!(
                "fps={STORYBOARD_TILES}/{seconds:.3},scale=160:90:force_original_aspect_ratio=decrease,pad=160:90:(ow-iw)/2:(oh-ih)/2,tile={STORYBOARD_COLUMNS}x{}",
                STORYBOARD_TILES / STORYBOARD_COLUMNS
            );
            run(
                &strings(&["-skip_frame", "nokey"]),
                &input,
                &strings(&[
                    "-an",
                    "-vf",
                    &filter,
                    "-frames:v",
                    "1",
                    "-q:v",
                    "6",
                    "-f",
                    "image2",
                ]),
                &temp,
                kind.timeout(),
            )
            .await
        }
        Derived::Low => {
            let metadata = importer::probe(&input, "mov").await?;
            if metadata.video_height() <= LOW_HEIGHT + 60 {
                bail!("This movie is already small enough");
            }
            let limit = budget.min(app.max_bytes);
            if limit < 1024 * 1024 {
                bail!("Storage quota leaves no space for a data saver copy");
            }
            let limit = limit.to_string();
            let scale = format!("scale=-2:{LOW_HEIGHT}");
            run(
                &[],
                &input,
                &strings(&[
                    "-map",
                    "0:v:0",
                    "-map",
                    "0:a:0?",
                    "-sn",
                    "-dn",
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "27",
                    "-pix_fmt",
                    "yuv420p",
                    "-vf",
                    &scale,
                    "-c:a",
                    "aac",
                    "-b:a",
                    "128k",
                    "-ac",
                    "2",
                    "-movflags",
                    "+faststart",
                    "-fs",
                    &limit,
                    "-f",
                    "mp4",
                ]),
                &temp,
                kind.timeout(),
            )
            .await
        }
    };
    let finish = async {
        result?;
        let bytes = tokio::fs::metadata(&temp).await?.len();
        let _guard = app.import_lock.lock().await;
        if bytes > importer::remaining(app, &media.owner).await? {
            bail!("Storage quota exceeded");
        }
        let target = path(app, &media.id, kind);
        tokio::fs::rename(&temp, &target).await?;
        let updated = sqlx::query("UPDATE media SET extra_bytes=extra_bytes+? WHERE id=?")
            .bind(bytes as i64)
            .bind(&media.id)
            .execute(&app.db)
            .await?;
        if updated.rows_affected() == 0 {
            let _ = tokio::fs::remove_file(&target).await;
            bail!("The movie was deleted");
        }
        Ok(())
    }
    .await;
    if finish.is_err() {
        let _ = tokio::fs::remove_file(&temp).await;
    }
    finish
}

/// Start preparing a derived file in the background unless it already exists
/// or is being prepared. Returns true when the file is ready now.
async fn ensure(app: &App, media: &Media, kind: Derived) -> bool {
    if tokio::fs::try_exists(path(app, &media.id, kind))
        .await
        .unwrap_or(false)
    {
        return true;
    }
    let key = key(&media.id, kind);
    if !app.derived.lock().await.insert(key.clone()) {
        return false;
    }
    let app = app.clone();
    let media = media.clone();
    tokio::spawn(async move {
        let permit = if kind == Derived::Poster {
            None
        } else {
            app.workers.clone().acquire_owned().await.ok()
        };
        if let Err(error) = generate(&app, &media, kind).await {
            tracing::info!(%error, media = %media.id, kind = kind.extension(), "derived file not prepared");
            app.derived.lock().await.insert(format!("{key}:failed"));
        }
        drop(permit);
        app.derived.lock().await.remove(&key);
    });
    false
}

async fn serve(
    app: App,
    headers: HeaderMap,
    id: String,
    method: Method,
    kind: Derived,
) -> ApiResult<Response> {
    let user = auth::user(&app, &headers).await?;
    let media = accessible(&app, &user.id, &id).await?;
    if app
        .derived
        .lock()
        .await
        .contains(&format!("{}:failed", key(&id, kind)))
    {
        return Err(ApiError::missing());
    }
    if !ensure(&app, &media, kind).await {
        return Ok((StatusCode::ACCEPTED, [("retry-after", "5")]).into_response());
    }
    stream_file(
        path(&app, &id, kind),
        kind.mime(),
        format!("\"{}-{}\"", media.hash, kind.extension()),
        headers,
        method,
    )
    .await
}

pub async fn poster(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    method: Method,
) -> ApiResult<Response> {
    serve(app, headers, id, method, Derived::Poster).await
}
pub async fn storyboard(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    method: Method,
) -> ApiResult<Response> {
    serve(app, headers, id, method, Derived::Storyboard).await
}
pub async fn low(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    method: Method,
) -> ApiResult<Response> {
    let user = auth::user(&app, &headers).await?;
    let media = accessible(&app, &user.id, &id).await?;
    let file = path(&app, &id, Derived::Low);
    if !tokio::fs::try_exists(&file).await.unwrap_or(false) {
        return Err(ApiError::missing());
    }
    stream_file(
        file,
        "video/mp4",
        format!("\"{}-480p\"", media.hash),
        headers,
        method,
    )
    .await
}

/// Status of the data saver copy; POST starts preparing it.
pub async fn quality(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    method: Method,
) -> ApiResult<impl IntoResponse> {
    let user = auth::user(&app, &headers).await?;
    let media = accessible(&app, &user.id, &id).await?;
    let failed = app
        .derived
        .lock()
        .await
        .contains(&format!("{}:failed", key(&id, Derived::Low)));
    let ready = tokio::fs::try_exists(path(&app, &id, Derived::Low))
        .await
        .unwrap_or(false);
    let status = if ready {
        "ready"
    } else if failed {
        "unavailable"
    } else if method == Method::POST {
        if ensure(&app, &media, Derived::Low).await {
            "ready"
        } else {
            "preparing"
        }
    } else if app.derived.lock().await.contains(&key(&id, Derived::Low)) {
        "preparing"
    } else {
        "none"
    };
    Ok(Json(
        json!({ "low": status, "storyboard": { "columns": STORYBOARD_COLUMNS, "tiles": STORYBOARD_TILES } }),
    ))
}

pub(super) fn filenames(id: &str) -> impl Iterator<Item = String> + '_ {
    Derived::ALL
        .into_iter()
        .map(move |kind| format!("{id}.{}", kind.extension()))
}
