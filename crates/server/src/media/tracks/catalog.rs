use crate::media::library::Media;
use crate::{
    ApiError, ApiResult, App,
    importer::{identify, probe},
};
use serde::Serialize;
use uuid::Uuid;

#[derive(Clone, Debug, sqlx::FromRow)]
pub(super) struct Track {
    pub id: String,
    pub media_id: String,
    pub kind: String,
    pub stream_index: Option<i64>,
    pub codec: String,
    pub label: String,
    pub language: String,
    pub bytes: i64,
    pub ready: bool,
    pub legacy: bool,
}
#[derive(Serialize)]
pub struct TrackInfo {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub language: String,
    pub src: String,
    pub uploaded: bool,
}
impl Track {
    pub fn extension(&self) -> &'static str {
        if self.kind == "audio" { "m4a" } else { "vtt" }
    }
    pub fn filename(&self) -> String {
        format!("{}.{}.{}", self.media_id, self.id, self.extension())
    }
    pub fn info(&self) -> TrackInfo {
        TrackInfo {
            id: self.id.clone(),
            kind: self.kind.clone(),
            label: self.label.clone(),
            language: self.language.clone(),
            src: if self.legacy {
                format!("/api/v1/media/{}/captions", self.media_id)
            } else {
                format!("/api/v1/media/{}/tracks/{}/content", self.media_id, self.id)
            },
            uploaded: self.stream_index.is_none() && !self.legacy,
        }
    }
}
pub(super) async fn rows(app: &App, id: &str) -> ApiResult<Vec<Track>> {
    Ok(sqlx::query_as("SELECT * FROM media_tracks WHERE media_id=? ORDER BY kind DESC,legacy DESC,stream_index IS NULL,stream_index,id").bind(id).fetch_all(&app.db).await?)
}
pub(super) async fn track(app: &App, media: &str, id: &str) -> ApiResult<Track> {
    sqlx::query_as("SELECT * FROM media_tracks WHERE media_id=? AND id=?")
        .bind(media)
        .bind(id)
        .fetch_optional(&app.db)
        .await?
        .ok_or_else(ApiError::missing)
}
fn clean(value: Option<&String>, fallback: &str) -> String {
    value
        .filter(|v| !v.trim().is_empty())
        .map(|v| v.chars().filter(|c| !c.is_control()).take(80).collect())
        .unwrap_or_else(|| fallback.to_owned())
}

fn tag<'a>(tags: &'a std::collections::HashMap<String, String>, name: &str) -> Option<&'a String> {
    tags.iter()
        .find(|(key, _)| key.eq_ignore_ascii_case(name))
        .map(|(_, value)| value)
}
pub(super) async fn discover(app: &App, media: &Media) -> ApiResult<()> {
    if media.track_scan_done {
        return Ok(());
    }
    let _lock = app.track_lock.lock().await;
    let scanned: bool = sqlx::query_scalar("SELECT track_scan_done FROM media WHERE id=?")
        .bind(&media.id)
        .fetch_optional(&app.db)
        .await?
        .ok_or_else(ApiError::missing)?;
    if scanned {
        return Ok(());
    }
    let _worker = app.workers.acquire().await.map_err(ApiError::internal)?;
    let original = app
        .data
        .join("media")
        .join(format!("{}.original", media.id));
    let (format, _) = identify(&original).await.map_err(ApiError::internal)?;
    let metadata = probe(&original, format).await.map_err(ApiError::internal)?;
    let audios = metadata
        .streams
        .iter()
        .filter(|stream| stream.codec_type.as_deref() == Some("audio"))
        .count();
    let mut audio_number = 0;
    let mut subtitle_number = 0;
    let mut tx = app.db.begin().await?;
    for stream in metadata.streams {
        let codec = stream.codec_name.as_deref().unwrap_or("");
        let (kind, number, legacy) = match stream.codec_type.as_deref() {
            Some("audio") if audios > 1 => {
                audio_number += 1;
                ("audio", audio_number, false)
            }
            Some("subtitle")
                if ["subrip", "webvtt", "mov_text", "ass", "ssa", "text"].contains(&codec) =>
            {
                subtitle_number += 1;
                (
                    "subtitles",
                    subtitle_number,
                    subtitle_number == 1 && media.has_captions,
                )
            }
            _ => continue,
        };
        let language = clean(tag(&stream.tags, "language"), "und");
        let default_label = format!(
            "{} {}",
            if kind == "audio" {
                "Audio"
            } else {
                "Subtitles"
            },
            number
        );
        let label = clean(tag(&stream.tags, "title"), &default_label);
        sqlx::query("INSERT OR IGNORE INTO media_tracks(id,media_id,kind,stream_index,codec,label,language,ready,legacy) VALUES(?,?,?,?,?,?,?,?,?)")
            .bind(Uuid::new_v4().to_string()).bind(&media.id).bind(kind).bind(i64::from(stream.index)).bind(codec).bind(label).bind(language).bind(legacy).bind(legacy).execute(&mut *tx).await?;
    }
    sqlx::query("UPDATE media SET track_scan_done=1 WHERE id=?")
        .bind(&media.id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}
