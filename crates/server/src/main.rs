mod app;
mod auth;
mod error;
mod http;
mod importer;
mod media;
mod network;
mod rooms;
mod storage;
mod tls;

pub use app::App;
pub use error::{ApiError, ApiResult};

#[tokio::main(flavor = "current_thread")]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "moviedate=info".into()),
        )
        .init();
    // Both reqwest and the HTTPS listener use rustls; pick one crypto backend.
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    if let [command, name] = arguments.as_slice()
        && command == "reset-password"
    {
        return auth::reset_from_cli(name).await;
    }
    let app = app::initialize().await?;
    let router = http::router(app.clone());
    let bind = app.network.bind;
    // Small WebSocket frames (sync commands, chat) must not wait for Nagle batching.
    let listener =
        axum::serve::ListenerExt::tap_io(tokio::net::TcpListener::bind(bind).await?, |tcp| {
            let _ = tcp.set_nodelay(true);
        });
    let secure = axum_server::Handle::new();
    tokio::spawn(tls::serve(app.clone(), router.clone(), secure.clone()));
    tracing::info!(%bind, "MovieDate is ready");
    for address in &app.network.addresses {
        tracing::info!(label=%address.label,url=%address.url,"Open MovieDate");
    }
    axum::serve(listener, router)
        .with_graceful_shutdown(async move {
            shutdown_signal().await;
            secure.graceful_shutdown(Some(std::time::Duration::from_secs(5)));
            rooms::checkpoint_all(&app).await;
        })
        .await?;
    Ok(())
}

async fn shutdown_signal() {
    #[cfg(unix)]
    if let Ok(mut terminate) =
        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
    {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = terminate.recv() => {}
        }
        return;
    }
    let _ = tokio::signal::ctrl_c().await;
}
