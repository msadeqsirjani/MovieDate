//! Imports from video pages (YouTube, Vimeo and the other sites yt-dlp
//! supports) when a link is a web page rather than a media file. yt-dlp is an
//! optional external tool, like FFmpeg; set MOVIEDATE_YTDLP to its path.
use super::{jobs::Job, transfer::temp};
use crate::App;
use anyhow::{Context, anyhow, bail};
use reqwest::Url;
use sha2::{Digest, Sha256};
use std::{path::PathBuf, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, BufReader},
    process::Command,
};
use tokio_util::sync::CancellationToken;

/// Prefer formats browsers play without conversion: H.264 video and AAC audio
/// up to 1080p, merged into MP4. Fall back to anything up to 1080p.
const FORMAT: &str = "bv*[vcodec^=avc1][height<=1080]+ba[acodec^=mp4a]/b[ext=mp4][height<=1080]/bv*[height<=1080]+ba/b[height<=1080]/b";

fn program() -> String {
    std::env::var("MOVIEDATE_YTDLP")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "yt-dlp".into())
}

/// Newer yt-dlp versions need a JavaScript runtime for full YouTube support.
/// Enable deno and Node.js when this yt-dlp understands the option.
async fn runtime_args() -> &'static [&'static str] {
    static SUPPORTED: tokio::sync::OnceCell<bool> = tokio::sync::OnceCell::const_new();
    let supported = *SUPPORTED
        .get_or_init(|| async {
            Command::new(program())
                .arg("--help")
                .kill_on_drop(true)
                .output()
                .await
                .is_ok_and(|output| {
                    String::from_utf8_lossy(&output.stdout).contains("--js-runtimes")
                })
        })
        .await;
    if supported {
        &["--js-runtimes", "deno", "--js-runtimes", "node"]
    } else {
        &[]
    }
}

fn prefix(app: &App, job: &Job) -> PathBuf {
    app.data.join("tmp").join(format!("{}.page", job.id))
}

async fn cleanup(app: &App, job: &Job) {
    let start = format!("{}.page", job.id);
    if let Ok(mut entries) = tokio::fs::read_dir(app.data.join("tmp")).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            if entry.file_name().to_string_lossy().starts_with(&start) {
                let _ = tokio::fs::remove_file(entry.path()).await;
            }
        }
    }
}

/// Parse yt-dlp progress lines produced by our template: `MD <done> <total> <estimate>`.
pub(super) fn progress(line: &str) -> Option<(u64, Option<u64>)> {
    let mut parts = line.strip_prefix("MD ")?.split_whitespace();
    let done = parts.next()?.parse::<f64>().ok()? as u64;
    let total = parts
        .by_ref()
        .filter_map(|value| value.parse::<f64>().ok())
        .find(|value| *value > 0.0)
        .map(|value| value as u64);
    Some((done, total))
}

/// Turn yt-dlp's last error line into a short message for the library.
pub(super) fn friendly_error(stderr: &str) -> String {
    let line = stderr
        .lines()
        .rev()
        .find(|line| line.starts_with("ERROR:"))
        .unwrap_or("")
        .trim_start_matches("ERROR:")
        .trim();
    let lower = line.to_lowercase();
    let outdated = stderr.contains("is older than 90 days");
    if outdated
        && (lower.contains("unavailable")
            || lower.contains("unable to extract")
            || lower.contains("http error 403"))
    {
        return "The server's yt-dlp is out of date and the site changed. Update it on the server (pip install -U yt-dlp or brew upgrade yt-dlp), then try again.".into();
    }
    if lower.contains("sign in") || lower.contains("private") || lower.contains("members") {
        "This video is private or needs a signed-in account.".into()
    } else if lower.contains("not available") || lower.contains("unavailable") {
        "This video is unavailable in the server's region or was removed.".into()
    } else if lower.contains("unsupported url") {
        "No video was found at this link.".into()
    } else if lower.contains("larger than max-filesize") || lower.contains("file is larger") {
        "The video is larger than your import limit or remaining storage.".into()
    } else if line.is_empty() {
        "The video page could not be downloaded.".into()
    } else {
        format!(
            "The video page could not be downloaded: {}",
            line.chars().take(160).collect::<String>()
        )
    }
}

/// Download the best playable video from a page into the job's `.part` file.
/// Returns the size, SHA-256 and the page's title.
pub(super) async fn download(
    app: &App,
    job: &Job,
    token: &CancellationToken,
    url: &Url,
    limit: u64,
) -> anyhow::Result<(u64, String, Option<String>)> {
    // YouTube sometimes refuses a stream URL with HTTP 403; a fresh attempt
    // gets new URLs and usually succeeds.
    let mut attempt = 1;
    loop {
        let result = run(app, job, token, url, limit).await;
        cleanup(app, job).await;
        match result {
            Err(error) if attempt < 3 && retryable(&error.to_string()) && !token.is_cancelled() => {
                attempt += 1;
                tracing::info!(
                    attempt,
                    "retrying video page download after a refused stream"
                );
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
            result => {
                return result.map_err(|error| {
                    let text = error.to_string();
                    if text.contains("ERROR:") {
                        anyhow!(friendly_error(&text))
                    } else {
                        error
                    }
                });
            }
        }
    }
}

fn retryable(stderr: &str) -> bool {
    stderr.contains("HTTP Error 403")
        || stderr.contains("HTTP Error 429")
        || stderr.contains("fragment")
}

async fn run(
    app: &App,
    job: &Job,
    token: &CancellationToken,
    url: &Url,
    limit: u64,
) -> anyhow::Result<(u64, String, Option<String>)> {
    let base = prefix(app, job);
    let output = format!("{}.%(ext)s", base.display());
    let title_file = format!("{}.title", base.display());
    let mut child = Command::new(program())
        .kill_on_drop(true)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .args(runtime_args().await)
        .args([
            "--ignore-config",
            "--no-cache-dir",
            "--no-playlist",
            "--no-part",
            "--no-mtime",
            "--newline",
            "--socket-timeout",
            "30",
            "--retries",
            "3",
            "--max-filesize",
            &limit.to_string(),
            "-f",
            FORMAT,
            "--merge-output-format",
            "mp4",
            "--progress-template",
            "download:MD %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s",
            "--print-to-file",
            "%(title)s",
            &title_file,
            "-o",
            &output,
            "--",
            url.as_str(),
        ])
        .spawn()
        .map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                anyhow!(
                    "This link is a web page, not a video file. To import from sites like YouTube, install yt-dlp on the server."
                )
            } else {
                anyhow!("yt-dlp could not start")
            }
        })?;
    let stdout = child.stdout.take().context("yt-dlp output unavailable")?;
    let mut stderr = child.stderr.take().context("yt-dlp errors unavailable")?;
    let errors = tokio::spawn(async move {
        let mut text = String::new();
        let _ = stderr.read_to_string(&mut text).await;
        text
    });
    let mut lines = BufReader::new(stdout).lines();
    let mut last = tokio::time::Instant::now();
    loop {
        let line = tokio::select! {
            _ = token.cancelled() => {
                let _ = child.kill().await;
                bail!("Import cancelled");
            }
            line = tokio::time::timeout(Duration::from_secs(120), lines.next_line()) => {
                line.map_err(|_| anyhow!("The video download stalled"))??
            }
        };
        let Some(line) = line else { break };
        if let Some((done, total)) = progress(&line)
            && last.elapsed() >= Duration::from_millis(500)
        {
            sqlx::query("UPDATE jobs SET received=?, total=? WHERE id=?")
                .bind(done.min(i64::MAX as u64) as i64)
                .bind(total.map(|value| value.min(i64::MAX as u64) as i64))
                .bind(&job.id)
                .execute(&app.db)
                .await?;
            last = tokio::time::Instant::now();
        }
    }
    let status = child.wait().await?;
    let errors = errors.await.unwrap_or_default();
    if !status.success() {
        // Raw output; download() retries or turns it into a friendly message.
        bail!(
            "{}",
            errors
                .trim()
                .chars()
                .rev()
                .take(2000)
                .collect::<String>()
                .chars()
                .rev()
                .collect::<String>()
        );
    }
    let file = format!("{}.mp4", base.display());
    let file = if tokio::fs::try_exists(&file).await.unwrap_or(false) {
        PathBuf::from(file)
    } else {
        find_output(app, job)
            .await
            .ok_or_else(|| anyhow!("yt-dlp finished without a video file"))?
    };
    let size = tokio::fs::metadata(&file).await?.len();
    if size == 0 || size > limit {
        bail!("The video is larger than your import limit or remaining storage.");
    }
    let part = temp(app, &job.id, "part");
    tokio::fs::rename(&file, &part).await?;
    let mut reader = tokio::fs::File::open(&part).await?;
    let mut digest = Sha256::new();
    let mut buffer = vec![0u8; 1024 * 1024];
    loop {
        let read = reader.read(&mut buffer).await?;
        if read == 0 {
            break;
        }
        digest.update(&buffer[..read]);
    }
    sqlx::query("UPDATE jobs SET received=?, total=? WHERE id=?")
        .bind(size as i64)
        .bind(size as i64)
        .bind(&job.id)
        .execute(&app.db)
        .await?;
    let title = tokio::fs::read_to_string(&title_file)
        .await
        .ok()
        .map(|title| title.trim().chars().take(200).collect::<String>())
        .filter(|title| !title.is_empty() && title != "NA");
    Ok((size, hex::encode(digest.finalize()), title))
}

async fn find_output(app: &App, job: &Job) -> Option<PathBuf> {
    let start = format!("{}.page.", job.id);
    let mut entries = tokio::fs::read_dir(app.data.join("tmp")).await.ok()?;
    while let Ok(Some(entry)) = entries.next_entry().await {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with(&start) && !name.ends_with(".title") {
            return Some(entry.path());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_progress_lines() {
        assert_eq!(progress("MD 1024 2048 NA"), Some((1024, Some(2048))));
        assert_eq!(progress("MD 10 NA 4096.5"), Some((10, Some(4096))));
        assert_eq!(progress("MD 10 NA NA"), Some((10, None)));
        assert_eq!(progress("[download] 5%"), None);
    }

    #[test]
    fn explains_common_failures() {
        assert!(friendly_error("ERROR: [youtube] abc: Private video. Sign in").contains("private"));
        assert!(friendly_error("ERROR: Unsupported URL: https://x").contains("No video"));
        assert!(friendly_error("").contains("could not be downloaded"));
        assert!(
            friendly_error("WARNING: Your yt-dlp version (2025.09.26) is older than 90 days!\nERROR: [youtube] x: This video is unavailable")
                .contains("out of date")
        );
    }
}
