CREATE TABLE users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
);
CREATE TABLE media (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    source TEXT NOT NULL,
    hash TEXT NOT NULL,
    original_bytes INTEGER NOT NULL,
    playable_bytes INTEGER NOT NULL,
    duration_ms REAL NOT NULL,
    codecs TEXT NOT NULL,
    has_captions INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE(owner, hash)
);
CREATE TABLE rooms (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    media_id TEXT REFERENCES media(id),
    position_ms REAL NOT NULL DEFAULT 0,
    epoch INTEGER NOT NULL DEFAULT 0,
    rev INTEGER NOT NULL DEFAULT 0,
    pause_on_buffer INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE members (
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id),
    PRIMARY KEY(room_id, user_id)
);
CREATE TRIGGER room_capacity BEFORE INSERT ON members
WHEN (SELECT COUNT(*) FROM members WHERE room_id = NEW.room_id) >= 2
BEGIN SELECT RAISE(ABORT, 'room full'); END;
CREATE TABLE invites (
    token_hash TEXT PRIMARY KEY,
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    used_at INTEGER
);
CREATE TABLE watch_history (
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
    position_ms REAL NOT NULL,
    updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY(room_id, media_id)
);
CREATE TABLE jobs (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    source TEXT NOT NULL,
    stage TEXT NOT NULL,
    received INTEGER NOT NULL DEFAULT 0,
    total INTEGER,
    error TEXT,
    media_id TEXT REFERENCES media(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX jobs_owner ON jobs(owner);
CREATE INDEX membership_user ON members(user_id);
CREATE INDEX media_owner ON media(owner);
