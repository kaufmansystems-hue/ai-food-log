-- The family database. Safe to run again: nothing here removes data.

CREATE TABLE IF NOT EXISTS family (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  code_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  is_main INTEGER NOT NULL DEFAULT 0,
  wrong_tries INTEGER NOT NULL DEFAULT 0,
  wait_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  is_main INTEGER NOT NULL DEFAULT 0,
  removed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);

-- Where a person's PIN was entered. expires_at is empty when the device remembers them.
CREATE TABLE IF NOT EXISTS unlocks (
  device_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  expires_at INTEGER,
  PRIMARY KEY (device_id, profile_id)
);

-- Every synced record. scope is 'shared' or a profile id.
-- kind is the kind of record: shared 'foods' and 'recipes'; private 'entries', 'meals', 'habits', 'settings', 'fasting',
-- 'weights' (weights a person typed in themselves) and 'coach' (coach check-ins and week plans). Private kinds are only
-- ever sent to or accepted from devices where that person's PIN was entered (see worker/src/sync.ts).
CREATE TABLE IF NOT EXISTS records (
  scope TEXT NOT NULL,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  deleted INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL,
  PRIMARY KEY (scope, kind, id)
);
CREATE INDEX IF NOT EXISTS records_by_seq ON records (scope, seq);

-- Older versions, kept 90 days.
CREATE TABLE IF NOT EXISTS history (
  scope TEXT NOT NULL,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  saved_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS history_by_record ON history (scope, kind, id);
CREATE INDEX IF NOT EXISTS history_by_age ON history (saved_at);

-- Wrong family codes, counted per connection.
CREATE TABLE IF NOT EXISTS tries (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  since INTEGER NOT NULL
);

-- Nightly backups, until the R2 bucket exists. Each backup is stored gzipped in parts. Only backups are ever removed.
CREATE TABLE IF NOT EXISTS backups (
  key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  counts TEXT NOT NULL,
  parts INTEGER NOT NULL,
  size INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS backup_parts (
  key TEXT NOT NULL,
  part INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (key, part)
);
-- Each night's backup run, to warn after two failed nights in a row.
CREATE TABLE IF NOT EXISTS backup_runs (
  at INTEGER NOT NULL,
  ok INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);

-- Ideas sent from the landing page. Who sent it is noted only if they were signed in. Only the main account reads them.
CREATE TABLE IF NOT EXISTS ideas (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  profile_id TEXT,
  profile_name TEXT,
  created_at INTEGER NOT NULL,
  ip_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ideas_by_ip ON ideas (ip_hash, created_at);

-- Google sign-in (2026-11). People sign in with Google; each device gets its own login (a session) that stays signed in.
-- scope is where the person's private data lives: their old PIN profile's id once they claim it, otherwise their own.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  scope TEXT NOT NULL UNIQUE,
  family_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS users_by_family ON users (family_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user_id);

-- Families. The one from before Google sign-in is id 'legacy', and its shared foods keep the scope 'shared'.
-- The join code is shown to the owner, so it is kept as it is. A new one replaces it.
CREATE TABLE IF NOT EXISTS families (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT,
  code TEXT,
  shared_scope TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

-- Old PIN profiles claimed by a Google login. Nothing is moved: the person's login now points at their old data.
CREATE TABLE IF NOT EXISTS claims (
  profile_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  claimed_at INTEGER NOT NULL
);


-- Health coaches (2026-12). A row means this client agreed, in the app, to let this coach see their diary, progress and typed
-- weights and set their macros. One coach at a time. Either of them can end it, which removes only this link.
-- targets: the macros the coach set (JSON); empty until they do.
CREATE TABLE IF NOT EXISTS coaching (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL UNIQUE,
  coach_id TEXT NOT NULL,
  since INTEGER NOT NULL,
  targets TEXT,
  targets_at INTEGER
);
CREATE INDEX IF NOT EXISTS coaching_by_coach ON coaching (coach_id);

-- A coach's invites: each works once, for a week.
CREATE TABLE IF NOT EXISTS coach_invites (
  code TEXT PRIMARY KEY,
  coach_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX IF NOT EXISTS coach_invites_by_coach ON coach_invites (coach_id);

-- Meals a coach planned for a client, by day. data: { breakfast: [items], lunch: [...], dinner: [...], snack: [...] }.
-- They belong to the link in coaching (link_id), and go when it ends. What the client logs from them is their own diary.
CREATE TABLE IF NOT EXISTS coach_plans (
  link_id TEXT NOT NULL,
  date TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (link_id, date)
);

-- What a client lets their coach see of their weight: 'body' (the weights, and body stats from a scale), 'all' (the weights), 'change' (only how much it moved) or 'none'.
-- No row means 'all', which is what people agreed to before there was a choice.
CREATE TABLE IF NOT EXISTS coach_sharing (
  link_id TEXT PRIMARY KEY,
  weight TEXT NOT NULL
);
