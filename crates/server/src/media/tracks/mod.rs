mod catalog;
mod prepare;
mod subtitles;
use crate::{ApiResult, App, auth, media::accessible};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, Method},
    response::Response,
};
use catalog::{TrackInfo, discover, rows};
pub use subtitles::{remove, upload};

pub(super) async fn extra_files(app: &App, id: &str) -> ApiResult<Vec<String>> {
    Ok(rows(app, id)
        .await?
        .into_iter()
        .filter(|track| !track.legacy)
        .map(|track| track.filename())
        .collect())
}

pub async fn list(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<Json<Vec<TrackInfo>>> {
    let user = auth::user(&app, &headers).await?;
    let media = accessible(&app, &user.id, &id).await?;
    discover(&app, &media).await?;
    let mut list: Vec<_> = rows(&app, &id)
        .await?
        .iter()
        .map(|track| track.info())
        .collect();
    if media.has_captions && !list.iter().any(|track| track.src.ends_with("/captions")) {
        list.insert(
            0,
            TrackInfo {
                id: "original-subtitles".into(),
                kind: "subtitles".into(),
                label: "Original subtitles".into(),
                language: "und".into(),
                src: format!("/api/v1/media/{id}/captions"),
                uploaded: false,
            },
        );
    }
    Ok(Json(list))
}
pub async fn content(
    State(app): State<App>,
    headers: HeaderMap,
    Path((id, track_id)): Path<(String, String)>,
    method: Method,
) -> ApiResult<Response> {
    let user = auth::user(&app, &headers).await?;
    let media = accessible(&app, &user.id, &id).await?;
    let track = prepare::prepared(&app, &media, &track_id).await?;
    accessible(&app, &user.id, &id).await?;
    let filename = if track.legacy {
        format!("{id}.vtt")
    } else {
        track.filename()
    };
    let mime = if track.kind == "audio" {
        "audio/mp4"
    } else {
        "text/vtt; charset=utf-8"
    };
    super::delivery::stream_file(
        app.data.join("media").join(filename),
        mime,
        format!("\"{}-{}\"", track.id, track.bytes),
        headers,
        method,
    )
    .await
}
