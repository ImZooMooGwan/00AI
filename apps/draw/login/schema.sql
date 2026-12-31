-- Session identifiers and one-use API grants are stored as SHA-256 digests only.
CREATE TABLE IF NOT EXISTS draw_logins(
 digest TEXT PRIMARY KEY, label TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS draw_login_expiry ON draw_logins(expires);
CREATE TABLE IF NOT EXISTS draw_grants(
 digest TEXT PRIMARY KEY, session_id TEXT NOT NULL, operation TEXT NOT NULL,
 expires INTEGER NOT NULL, FOREIGN KEY(session_id) REFERENCES draw_logins(digest) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS draw_grant_expiry ON draw_grants(expires);
CREATE INDEX IF NOT EXISTS draw_grant_session ON draw_grants(session_id);

-- This single D1-local key makes account pseudonyms stable across sessions.
-- Preserve this row when migrating D1. Existing sessions lack an actor and expire normally.
CREATE TABLE IF NOT EXISTS draw_account_key (
 slot INTEGER PRIMARY KEY CHECK(slot=1),
 material TEXT NOT NULL CHECK(length(material)=64)
);
INSERT OR IGNORE INTO draw_account_key(slot,material) VALUES (1,lower(hex(randomblob(32))));
CREATE TABLE IF NOT EXISTS draw_session_actors (
 session_id TEXT PRIMARY KEY REFERENCES draw_logins(digest) ON DELETE CASCADE,
 actor TEXT NOT NULL CHECK(length(actor)=64)
);
