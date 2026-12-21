use super::{
    accessible,
    ranges::{ByteRange, parse_range},
};
use crate::{ApiError, ApiResult, App, auth};
use axum::{
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode, header},
    response::{IntoResponse, Response},
};
use std::path::PathBuf;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;

pub async fn content(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    method: Method,
) -> ApiResult<Response> {
    let user = auth::user(&app, &headers).await?;
    let media = accessible(&app, &user.id, &id).await?;
    let extension = if media.playable_bytes > 0 {
        "mp4"
    } else {
        "original"
    };
    let etag = format!("\"{}-{}\"", media.hash, extension);
    stream_file(
        app.data
            .join("media")
            .join(format!("{}.{}", media.id, extension)),
        "video/mp4",
        etag,
        headers,
        method,
    )
    .await
}

pub(super) async fn stream_file(
    path: PathBuf,
    mime: &str,
    etag: String,
    headers: HeaderMap,
    method: Method,
) -> ApiResult<Response> {
    let mut file = tokio::fs::File::open(path).await?;
    let len = file.metadata().await?.len();
    let mut builder = Response::builder()
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, "private, no-cache")
        .header(header::ETAG, &etag);
    if headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|value| {
            value
                .split(',')
                .any(|tag| tag.trim() == etag || tag.trim() == "*")
        })
    {
        return builder
            .status(StatusCode::NOT_MODIFIED)
            .body(Body::empty())
            .map_err(ApiError::internal);
    }
    let range = if method == Method::HEAD
        || headers
            .get(header::IF_RANGE)
            .is_some_and(|value| value.to_str().ok() != Some(etag.as_str()))
    {
        None
    } else {
        headers
            .get(header::RANGE)
            .and_then(|value| value.to_str().ok())
    };
    let (offset, length) = match parse_range(range, len) {
        ByteRange::Full => {
            builder = builder.status(StatusCode::OK);
            (0, len)
        }
        ByteRange::Partial(start, end) => {
            builder = builder
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{len}"));
            (start, end - start + 1)
        }
        ByteRange::Unsatisfiable => {
            return builder
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{len}"))
                .body(Body::empty())
                .map_err(ApiError::internal);
        }
    };
    builder = builder.header(header::CONTENT_LENGTH, length);
    if method == Method::HEAD {
        return builder.body(Body::empty()).map_err(ApiError::internal);
    }
    file.seek(std::io::SeekFrom::Start(offset)).await?;
    builder
        .body(Body::from_stream(ReaderStream::with_capacity(
            file.take(length),
            64 * 1024,
        )))
        .map_err(ApiError::internal)
}

pub async fn captions(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let user = auth::user(&app, &headers).await?;
    let media = accessible(&app, &user.id, &id).await?;
    if !media.has_captions {
        return Err(ApiError::missing());
    }
    let file =
        tokio::fs::File::open(app.data.join("media").join(format!("{}.vtt", media.id))).await?;
    Ok((
        [
            (header::CONTENT_TYPE, "text/vtt; charset=utf-8"),
            (header::CACHE_CONTROL, "private, no-cache"),
        ],
        Body::from_stream(ReaderStream::new(file)),
    ))
}
