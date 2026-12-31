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

-- v4 additions are idempotent and leave earlier rounds, membership and signatures unchanged.
CREATE TABLE IF NOT EXISTS draw_notices(
 ref TEXT PRIMARY KEY, org TEXT NOT NULL, norm TEXT NOT NULL, notice TEXT NOT NULL,
 revision INTEGER NOT NULL, deadline TEXT NOT NULL, url TEXT NOT NULL,
 require_ledger INTEGER NOT NULL, UNIQUE(org,norm)
);
CREATE TABLE IF NOT EXISTS draw_transfers(
 seq INTEGER PRIMARY KEY AUTOINCREMENT, transferId TEXT NOT NULL UNIQUE, round_id TEXT NOT NULL,
 original TEXT NOT NULL, previous TEXT NOT NULL, successor TEXT NOT NULL, manager TEXT NOT NULL,
 status TEXT NOT NULL, reason TEXT NOT NULL, requested INTEGER NOT NULL, reviewer TEXT, updated INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS draw_transfer_one ON draw_transfers(round_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS draw_transfer_history ON draw_transfers(round_id,seq);
CREATE TABLE IF NOT EXISTS draw_proof_parts(
 code TEXT NOT NULL, digest TEXT NOT NULL, part INTEGER NOT NULL, content TEXT NOT NULL,
 PRIMARY KEY(code,digest,part)
);
CREATE TABLE IF NOT EXISTS draw_receipts(
 code TEXT NOT NULL, number TEXT NOT NULL, issued INTEGER NOT NULL,
 PRIMARY KEY(code,number)
);

-- v5: additive tables. Existing v4 projects are never promoted implicitly.
CREATE TABLE IF NOT EXISTS draw_v5_policy(
 ref TEXT PRIMARY KEY REFERENCES draw_projects(ref), rules TEXT NOT NULL, office TEXT,
 signed_registration TEXT, published TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS draw_v5_events(
 seq INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL, round INTEGER NOT NULL,
 attempt TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, fingerprint TEXT NOT NULL,
 body TEXT NOT NULL, receipt TEXT, UNIQUE(ref,round,attempt,kind,fingerprint)
);
CREATE INDEX IF NOT EXISTS draw_v5_event_order ON draw_v5_events(ref,round,seq);
CREATE TABLE IF NOT EXISTS draw_v5_permits(
 grant_id TEXT PRIMARY KEY REFERENCES draw_grants(digest) ON DELETE CASCADE,
 context TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS draw_v5_evidence(
 ref TEXT NOT NULL, round INTEGER NOT NULL, kind TEXT NOT NULL, fingerprint TEXT NOT NULL,
 document TEXT NOT NULL, PRIMARY KEY(ref,round,kind,fingerprint)
);

-- Self-declared beta affiliations, removed with the login. No directory privileges.
CREATE TABLE IF NOT EXISTS draw_beta_sessions(
 session_id TEXT PRIMARY KEY REFERENCES draw_logins(digest) ON DELETE CASCADE,
 agency TEXT NOT NULL CHECK(length(agency) BETWEEN 1 AND 24),
 department TEXT NOT NULL CHECK(length(department) BETWEEN 1 AND 24)
);
