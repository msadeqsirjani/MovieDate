use crate::{network::Network, rooms, storage};
use sqlx::SqlitePool;
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    sync::Arc,
    time::Instant,
};
use tokio::sync::{Mutex, Semaphore, broadcast};
use tokio_util::sync::CancellationToken;

#[derive(Clone)]
pub struct App(Arc<AppState>);

pub struct AppState {
    pub(crate) db: SqlitePool,
    pub(crate) data: PathBuf,
    pub(crate) network: Network,
    pub(crate) registration_code: Option<String>,
    pub(crate) max_bytes: u64,
    pub(crate) quota_bytes: u64,
    pub(crate) start: Instant,
    pub(crate) rooms: Mutex<HashMap<String, rooms::RoomHandle>>,
    pub(crate) cancellations: Mutex<HashMap<String, CancellationToken>>,
    pub(crate) workers: Arc<Semaphore>,
    pub(crate) password_worker: Arc<Semaphore>,
    pub(crate) import_lock: Mutex<()>,
    pub(crate) resumable_upload: Mutex<()>,
    pub(crate) track_lock: Mutex<()>,
    pub(crate) derived: Mutex<HashSet<String>>,
    pub(crate) ice_servers: serde_json::Value,
    pub(crate) auth_attempts: Mutex<HashMap<String, (Instant, u32)>>,
    pub(crate) session_revocations: broadcast::Sender<String>,
}

impl std::ops::Deref for App {
    type Target = AppState;
    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl App {
    pub(crate) fn now(&self) -> f64 {
        self.start.elapsed().as_secs_f64() * 1000.0
    }
}

fn env_number(name: &str, default: u64) -> anyhow::Result<u64> {
    match std::env::var(name) {
        Ok(value) => Ok(value.parse()?),
        Err(_) => Ok(default),
    }
}

pub async fn initialize() -> anyhow::Result<App> {
    let data = PathBuf::from(std::env::var("MOVIEDATE_DATA").unwrap_or_else(|_| "data".into()));
    tokio::fs::create_dir_all(data.join("media")).await?;
    tokio::fs::create_dir_all(data.join("tmp")).await?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tokio::fs::set_permissions(&data, std::fs::Permissions::from_mode(0o700)).await?;
    }
    let data = tokio::fs::canonicalize(data).await?;
    let db = storage::open(&data).await?;
    storage::recover(&db, &data).await?;
    let resumable_jobs: Vec<String> = sqlx::query_scalar(
        "SELECT id FROM jobs WHERE resumable=1 AND stage IN ('queued','receiving')",
    )
    .fetch_all(&db)
    .await?;
    let network = Network::from_env()?;
    let ice_servers = match std::env::var("MOVIEDATE_ICE_SERVERS") {
        Ok(value) if !value.trim().is_empty() => {
            let parsed: serde_json::Value = serde_json::from_str(&value)?;
            anyhow::ensure!(
                parsed.is_array(),
                "MOVIEDATE_ICE_SERVERS must be a JSON array of RTCIceServer objects"
            );
            parsed
        }
        _ => serde_json::Value::Array(Vec::new()),
    };
    let max_bytes = env_number("MOVIEDATE_MAX_BYTES", 10 * 1024 * 1024 * 1024)?;
    let quota_bytes = env_number("MOVIEDATE_QUOTA_BYTES", 30 * 1024 * 1024 * 1024)?;
    let workers = env_number("MOVIEDATE_WORKERS", 1)?;
    anyhow::ensure!(
        max_bytes > 0
            && max_bytes <= i64::MAX as u64
            && quota_bytes > 0
            && quota_bytes <= i64::MAX as u64,
        "Storage limits must be positive and fit into SQLite integers."
    );
    anyhow::ensure!(
        workers > 0 && workers <= Semaphore::MAX_PERMITS as u64,
        "MOVIEDATE_WORKERS must be a positive worker count within the semaphore limit"
    );
    Ok(App(Arc::new(AppState {
        db,
        data,
        network,
        registration_code: std::env::var("MOVIEDATE_REGISTRATION_CODE")
            .ok()
            .filter(|s| !s.is_empty()),
        max_bytes,
        quota_bytes,
        start: Instant::now(),
        rooms: Mutex::new(HashMap::new()),
        cancellations: Mutex::new(
            resumable_jobs
                .into_iter()
                .map(|id| (id, CancellationToken::new()))
                .collect(),
        ),
        workers: Arc::new(Semaphore::new(workers as usize)),
        password_worker: Arc::new(Semaphore::new(1)),
        import_lock: Mutex::new(()),
        resumable_upload: Mutex::new(()),
        track_lock: Mutex::new(()),
        derived: Mutex::new(HashSet::new()),
        ice_servers,
        auth_attempts: Mutex::new(HashMap::new()),
        session_revocations: broadcast::channel(32).0,
    })))
}
