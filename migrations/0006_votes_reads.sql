CREATE TABLE watchlist_votes (
    entry_id TEXT NOT NULL REFERENCES watchlist(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY(entry_id, user_id)
);
CREATE TABLE chat_reads (
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL,
    PRIMARY KEY(room_id, user_id)
);
