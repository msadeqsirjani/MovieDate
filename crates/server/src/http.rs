use crate::{ApiError, App, auth, importer, media, rooms};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Request, State},
    http::{HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, post, put},
};
use rust_embed::RustEmbed;
use serde_json::json;

#[derive(RustEmbed)]
#[folder = "../../frontend/dist/"]
struct Assets;

async fn assets(request: Request) -> Response {
    let path = request.uri().path().trim_start_matches('/');
    if request.method() != Method::GET && request.method() != Method::HEAD {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    if path.starts_with("api/") {
        return StatusCode::NOT_FOUND.into_response();
    }
    let name = if path.is_empty() || !path.contains('.') {
        "index.html"
    } else {
        path
    };
    match Assets::get(name) {
        Some(asset) => (
            [
                (
                    header::CONTENT_TYPE,
                    if name == "manifest.webmanifest" {
                        "application/manifest+json".into()
                    } else {
                        mime_guess::from_path(name)
                            .first_or_octet_stream()
                            .to_string()
                    },
                ),
                (
                    header::CACHE_CONTROL,
                    if matches!(
                        name,
                        "index.html" | "sw.js" | "manifest.webmanifest" | "offline.html"
                    ) {
                        "no-cache".into()
                    } else {
                        "public, max-age=31536000, immutable".into()
                    },
                ),
            ],
            asset.data.into_owned(),
        )
            .into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn security(State(app): State<App>, request: Request, next: Next) -> Response {
    let path = request.uri().path();
    let unsafe_method = !matches!(
        *request.method(),
        Method::GET | Method::HEAD | Method::OPTIONS
    );
    if path.starts_with("/api/")
        && (unsafe_method || path.ends_with("/ws"))
        && !app.network.allows(request.headers())
    {
        return ApiError::forbidden().into_response();
    }
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' blob:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"));
    response
}

pub fn router(app: App) -> Router {
    let api = Router::new()
        .route("/health", get(|| async { Json(json!({"status": "ok"})) }))
        .route("/auth/register", post(auth::register))
        .route("/auth/login", post(auth::login))
        .route("/auth/logout", post(auth::logout))
        .route("/auth/me", get(auth::me))
        .route("/auth/password", post(auth::change_password))
        .route("/auth/account", delete(auth::delete_account))
        .route("/rooms", get(rooms::list).post(rooms::create))
        .route(
            "/rooms/{id}",
            get(rooms::get_room)
                .delete(rooms::remove)
                .patch(rooms::rename),
        )
        .route("/rooms/{id}/invites", post(rooms::invite))
        .route("/invites/redeem", post(rooms::redeem))
        .route("/rooms/{id}/media", post(rooms::select_media))
        .route("/rooms/{id}/extras", get(rooms::extras))
        .route("/rooms/{id}/schedule", put(rooms::schedule))
        .route("/rooms/{id}/watchlist", post(rooms::add_watch))
        .route(
            "/rooms/{id}/watchlist/{entry}",
            axum::routing::patch(rooms::update_watch).delete(rooms::remove_watch),
        )
        .route("/rooms/{id}/watchlist/{entry}/vote", put(rooms::vote_watch))
        .route("/rooms/{id}/bookmarks", post(rooms::add_bookmark))
        .route(
            "/rooms/{id}/bookmarks/{entry}",
            delete(rooms::remove_bookmark),
        )
        .route("/rooms/{id}/ws", get(rooms::websocket))
        .route("/media", get(media::list))
        .route("/media/{id}", delete(media::delete))
        .route(
            "/media/{id}/content",
            get(media::content).head(media::content),
        )
        .route("/media/{id}/tracks", get(media::tracks))
        .route(
            "/media/{id}/tracks/{track}/content",
            get(media::track_content).head(media::track_content),
        )
        .route("/media/{id}/subtitles", post(media::upload_subtitle))
        .route("/media/{id}/tracks/{track}", delete(media::remove_subtitle))
        .route("/media/{id}/captions", get(media::captions))
        .route("/media/{id}/poster", get(media::poster).head(media::poster))
        .route(
            "/media/{id}/storyboard",
            get(media::storyboard).head(media::storyboard),
        )
        .route("/media/{id}/low", get(media::low).head(media::low))
        .route(
            "/media/{id}/quality",
            get(media::quality).post(media::quality),
        )
        .route("/media/uploads", post(importer::create_upload))
        .route("/media/imports", post(importer::create_import))
        .route("/jobs", get(importer::list))
        .route(
            "/jobs/{id}",
            get(importer::get_job).delete(importer::dismiss),
        )
        .route(
            "/jobs/{id}/upload",
            put(importer::upload)
                .patch(importer::chunk)
                .layer(DefaultBodyLimit::disable()),
        )
        .route("/jobs/{id}/complete", post(importer::complete))
        .route("/jobs/{id}/cancel", post(importer::cancel))
        .route("/settings", get(auth::settings));
    Router::new()
        .nest("/api/v1", api)
        .fallback(assets)
        .layer(middleware::from_fn_with_state(app.clone(), security))
        .with_state(app)
}
