ALTER TABLE media ADD COLUMN track_scan_done INTEGER NOT NULL DEFAULT 0;
ALTER TABLE media ADD COLUMN extra_bytes INTEGER NOT NULL DEFAULT 0;
CREATE TABLE media_tracks (
    id TEXT PRIMARY KEY,
    media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('audio','subtitles')),
    stream_index INTEGER,
    codec TEXT NOT NULL,
    label TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'und',
    bytes INTEGER NOT NULL DEFAULT 0,
    ready INTEGER NOT NULL DEFAULT 0,
    legacy INTEGER NOT NULL DEFAULT 0,
    UNIQUE(media_id, kind, stream_index)
);
CREATE INDEX tracks_media ON media_tracks(media_id, kind, stream_index);
