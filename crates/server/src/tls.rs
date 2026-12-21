//! Optional HTTPS listener for the local network. Browsers only allow camera
//! and microphone access on secure pages, so phones that open MovieDate by
//! IP address need HTTPS. A self-signed certificate is generated once and
//! stored with the private data unless MOVIEDATE_TLS_CERT/KEY are provided.
use crate::App;
use axum_server::tls_rustls::RustlsConfig;
use std::path::{Path, PathBuf};

async fn certificate(app: &App) -> anyhow::Result<(PathBuf, PathBuf)> {
    if let (Ok(cert), Ok(key)) = (
        std::env::var("MOVIEDATE_TLS_CERT"),
        std::env::var("MOVIEDATE_TLS_KEY"),
    ) {
        return Ok((cert.into(), key.into()));
    }
    let folder = app.data.join("tls");
    tokio::fs::create_dir_all(&folder).await?;
    let cert = folder.join("cert.pem");
    let key = folder.join("key.pem");
    let names_file = folder.join("names.txt");
    let mut names = vec!["localhost".to_owned(), "127.0.0.1".to_owned()];
    names.extend(app.network.lan_ips.iter().map(ToString::to_string));
    let wanted = names.join("\n");
    let current = tokio::fs::read_to_string(&names_file)
        .await
        .unwrap_or_default();
    if current != wanted || !exists(&cert).await || !exists(&key).await {
        let generated = rcgen::generate_simple_self_signed(names)?;
        tokio::fs::write(&cert, generated.cert.pem()).await?;
        write_private(&key, generated.key_pair.serialize_pem()).await?;
        tokio::fs::write(&names_file, wanted).await?;
        tracing::info!("generated a self-signed certificate for local HTTPS");
    }
    Ok((cert, key))
}

async fn exists(path: &Path) -> bool {
    tokio::fs::try_exists(path).await.unwrap_or(false)
}

async fn write_private(path: &Path, contents: String) -> anyhow::Result<()> {
    tokio::fs::write(path, contents).await?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tokio::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600)).await?;
    }
    Ok(())
}

/// Serve the router over HTTPS until the handle shuts down.
pub async fn serve(app: App, router: axum::Router, handle: axum_server::Handle) {
    let Some(address) = app.network.https else {
        return;
    };
    let result = async {
        let (cert, key) = certificate(&app).await?;
        let config = RustlsConfig::from_pem_file(cert, key).await?;
        tracing::info!(%address, "Secure local address ready (needed for camera on phones)");
        let acceptor = axum_server::tls_rustls::RustlsAcceptor::new(config)
            .acceptor(axum_server::accept::NoDelayAcceptor::new());
        axum_server::bind(address)
            .acceptor(acceptor)
            .handle(handle)
            .serve(router.into_make_service())
            .await?;
        anyhow::Ok(())
    }
    .await;
    if let Err(error) = result {
        tracing::warn!(%error, "HTTPS listener unavailable; set MOVIEDATE_HTTPS_PORT=off to silence");
    }
}
