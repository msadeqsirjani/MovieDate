use super::{
    jobs::{Job, remaining},
    probe::{Probe, ffmpeg, probe},
    transfer::temp,
};
use crate::App;
use anyhow::bail;

pub(super) struct Prepared {
    pub duration_ms: f64,
    pub codecs: String,
    pub playable_bytes: u64,
    pub caption_bytes: u64,
}

pub(super) async fn rendition(
    app: &App,
    job: &Job,
    bytes: u64,
    format: &str,
    mp4: bool,
    metadata: &Probe,
) -> anyhow::Result<Prepared> {
    let input = temp(app, &job.id, "part");
    let output = temp(app, &job.id, "mp4");
    let duration_ms = metadata.duration_ms()?;
    let mut prepared = Prepared {
        duration_ms,
        codecs: "H.264".into(),
        playable_bytes: 0,
        caption_bytes: 0,
    };
    if metadata
        .streams
        .iter()
        .any(|s| s.codec_type.as_deref() == Some("audio"))
    {
        prepared.codecs.push_str(" / AAC");
    }
    let budget = remaining(app, &job.owner).await?.saturating_sub(bytes);
    if !mp4 || !metadata.suitable_codecs() {
        let limit = budget.min(app.max_bytes);
        if limit < 1024 {
            bail!("Storage quota leaves no space for a playable rendition");
        }
        let limit_text = limit.to_string();
        let common = [
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-sn",
            "-dn",
            "-movflags",
            "+faststart",
            "-fs",
            &limit_text,
            "-f",
            "mp4",
        ];
        let mut copy = common.to_vec();
        copy.extend(["-c", "copy"]);
        let remux =
            metadata.suitable_codecs() && ffmpeg(&input, format, &copy, &output).await.is_ok();
        if !remux {
            let mut transcode = common.to_vec();
            transcode.extend([
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-tune",
                "zerolatency",
                "-crf",
                "22",
                "-pix_fmt",
                "yuv420p",
                "-vf",
                "scale='min(1920,iw)':'min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
                "-c:a",
                "aac",
                "-ac",
                "2",
            ]);
            ffmpeg(&input, format, &transcode, &output).await?;
        }
        let output_metadata = probe(&output, "mov").await?;
        if output_metadata.duration_ms()? < duration_ms - 250.0
            || !output_metadata.suitable_codecs()
        {
            bail!("The prepared video is incomplete or incompatible. Check your quota.");
        }
        prepared.playable_bytes = tokio::fs::metadata(&output).await?.len();
        if prepared.playable_bytes > limit {
            bail!("Prepared video exceeds storage quota");
        }
    }
    let captions = temp(app, &job.id, "vtt");
    let caption_budget = budget
        .saturating_sub(prepared.playable_bytes)
        .min(10 * 1024 * 1024);
    if caption_budget > 1024
        && metadata
            .streams
            .iter()
            .any(|s| s.codec_type.as_deref() == Some("subtitle"))
    {
        let limit = caption_budget.to_string();
        if ffmpeg(
            &input,
            format,
            &[
                "-map", "0:s:0", "-c:s", "webvtt", "-fs", &limit, "-f", "webvtt",
            ],
            &captions,
        )
        .await
        .is_ok()
        {
            let size = tokio::fs::metadata(&captions).await?.len();
            if size <= caption_budget {
                prepared.caption_bytes = size;
            }
        }
    }
    Ok(prepared)
}
