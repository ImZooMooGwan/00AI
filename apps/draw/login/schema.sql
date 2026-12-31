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
