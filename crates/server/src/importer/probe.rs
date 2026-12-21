use anyhow::{anyhow, bail};
use serde::Deserialize;
use std::{collections::HashMap, path::Path as FsPath, process::Stdio, time::Duration};
use tokio::{io::AsyncReadExt, process::Command};

#[derive(Deserialize)]
pub(crate) struct Probe {
    format: ProbeFormat,
    pub(crate) streams: Vec<ProbeStream>,
}
#[derive(Deserialize)]
struct ProbeFormat {
    duration: Option<String>,
}
#[derive(Deserialize)]
pub(crate) struct ProbeStream {
    pub(crate) index: u32,
    pub(crate) codec_type: Option<String>,
    pub(crate) codec_name: Option<String>,
    #[serde(default)]
    pub(crate) tags: HashMap<String, String>,
    width: Option<u32>,
    height: Option<u32>,
    pix_fmt: Option<String>,
}
impl Probe {
    pub(super) fn duration_ms(&self) -> anyhow::Result<f64> {
        let value = self
            .format
            .duration
            .as_deref()
            .and_then(|v| v.parse::<f64>().ok())
            .ok_or_else(|| anyhow!("Video has no valid duration"))?;
        if !value.is_finite() || !(0.01..=43200.0).contains(&value) {
            bail!("Video duration must be between 0.01 seconds and 12 hours");
        }
        Ok(value * 1000.0)
    }
    pub(crate) fn video_height(&self) -> u32 {
        self.streams
            .iter()
            .find(|s| s.codec_type.as_deref() == Some("video"))
            .and_then(|s| s.height)
            .unwrap_or(0)
    }
    pub(super) fn suitable_codecs(&self) -> bool {
        self.streams
            .iter()
            .find(|s| s.codec_type.as_deref() == Some("video"))
            .is_some_and(|s| {
                s.codec_name.as_deref() == Some("h264") && s.pix_fmt.as_deref() == Some("yuv420p")
            })
            && self
                .streams
                .iter()
                .filter(|s| s.codec_type.as_deref() == Some("audio"))
                .all(|s| s.codec_name.as_deref() == Some("aac"))
    }
}

pub(crate) async fn identify(path: &FsPath) -> anyhow::Result<(&'static str, bool)> {
    let mut file = tokio::fs::File::open(path).await?;
    let mut bytes = [0u8; 64];
    let n = file.read(&mut bytes).await?;
    let bytes = &bytes[..n];
    if bytes.get(4..8) == Some(b"ftyp") {
        let direct = matches!(
            bytes.get(8..12),
            Some(b"isom" | b"iso2" | b"mp41" | b"mp42" | b"avc1" | b"M4V ")
        );
        Ok(("mov", direct))
    } else if bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) {
        Ok(("matroska", false))
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"AVI ") {
        Ok(("avi", false))
    } else {
        bail!("Unsupported media container. Upload an MP4, MOV, MKV, WebM or AVI file.")
    }
}
pub(crate) async fn probe(path: &FsPath, format: &str) -> anyhow::Result<Probe> {
    let output = tokio::time::timeout(
        Duration::from_secs(45),
        Command::new("ffprobe")
            .kill_on_drop(true)
            .args([
                "-v",
                "error",
                "-protocol_whitelist",
                "file,pipe",
                "-max_streams",
                "32",
                "-threads",
                "1",
                "-f",
                format,
                "-show_entries",
                "format=duration:stream=index,codec_type,codec_name,width,height,pix_fmt:stream_tags=language,title",
                "-of",
                "json",
            ])
            .arg(path)
            .output(),
    )
    .await
    .map_err(|_| anyhow!("Media validation timed out"))?
    .map_err(|_| anyhow!("FFprobe is required on the server"))?;
    if !output.status.success() {
        bail!("File is not a valid supported video");
    }
    let data: Probe = serde_json::from_slice(&output.stdout)
        .map_err(|_| anyhow!("Could not read video metadata"))?;
    let video = data
        .streams
        .iter()
        .find(|s| s.codec_type.as_deref() == Some("video"))
        .ok_or_else(|| anyhow!("File contains no video track"))?;
    if video.width.unwrap_or(0) == 0
        || video.height.unwrap_or(0) == 0
        || video.width.unwrap_or(0) > 8192
        || video.height.unwrap_or(0) > 4320
    {
        bail!("Unsupported video dimensions");
    }
    data.duration_ms()?;
    Ok(data)
}
pub(crate) async fn ffmpeg(
    input: &FsPath,
    format: &str,
    args: &[&str],
    output: &FsPath,
) -> anyhow::Result<()> {
    let status = tokio::time::timeout(
        Duration::from_secs(5400),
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
                "-filter_threads",
                "1",
                "-filter_complex_threads",
                "1",
                "-protocol_whitelist",
                "file,pipe",
                "-max_streams",
                "32",
                "-threads",
                "1",
                "-f",
                format,
                "-i",
            ])
            .arg(input)
            .args(args)
            .args(["-threads", "1"])
            .arg(output)
            .status(),
    )
    .await
    .map_err(|_| anyhow!("Video preparation timed out"))?
    .map_err(|_| anyhow!("FFmpeg is required on the server"))?;
    if !status.success() {
        bail!("FFmpeg could not prepare this video");
    }
    Ok(())
}
