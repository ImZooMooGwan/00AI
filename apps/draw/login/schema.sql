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

-- Issuer IDs and pseudonymous account identifiers only. No applicant records.
CREATE TABLE IF NOT EXISTS draw_members(
 actor TEXT PRIMARY KEY, org TEXT NOT NULL, dept TEXT NOT NULL, role TEXT NOT NULL, updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS draw_projects(
 ref TEXT PRIMARY KEY, org TEXT NOT NULL, project TEXT NOT NULL, dept TEXT NOT NULL,
 dual INTEGER NOT NULL, rate INTEGER NOT NULL, review TEXT NOT NULL, key TEXT NOT NULL,
 created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS draw_rounds(
 ref TEXT NOT NULL, round INTEGER NOT NULL, org TEXT NOT NULL, project TEXT NOT NULL,
 dept TEXT NOT NULL, owner TEXT NOT NULL, dual INTEGER NOT NULL, rate INTEGER NOT NULL,
 request TEXT NOT NULL UNIQUE, seal TEXT NOT NULL, prior TEXT NOT NULL, reason TEXT NOT NULL,
 id TEXT UNIQUE, code TEXT UNIQUE, status TEXT NOT NULL, created INTEGER NOT NULL, issued INTEGER,
 reviewer TEXT, signature TEXT, media TEXT, proof TEXT,
 PRIMARY KEY(ref,round)
);
CREATE INDEX IF NOT EXISTS draw_access ON draw_rounds(org,dept,created);
CREATE INDEX IF NOT EXISTS draw_owned ON draw_rounds(owner,created);
CREATE TABLE IF NOT EXISTS draw_audit(
 seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT NOT NULL,
 event TEXT NOT NULL, detail TEXT NOT NULL
);
