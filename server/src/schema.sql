CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan','admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  state JSONB NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS balls (
  match_id TEXT NOT NULL REFERENCES matches(id),
  seq INTEGER NOT NULL,
  cycle INTEGER NOT NULL,
  innings INTEGER NOT NULL,
  over_no INTEGER NOT NULL,
  data JSONB NOT NULL,
  commentary TEXT,
  commentary_source TEXT,
  PRIMARY KEY (match_id, seq)
);
CREATE INDEX IF NOT EXISTS balls_cycle ON balls (match_id, cycle, innings, seq);
CREATE TABLE IF NOT EXISTS predictions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  match_id TEXT NOT NULL REFERENCES matches(id),
  cycle INTEGER NOT NULL,
  innings INTEGER NOT NULL,
  over_no INTEGER NOT NULL,
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5','6-10','11+')),
  points INTEGER,
  over_runs INTEGER,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','scored','void')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, match_id, cycle, innings, over_no)
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id SERIAL PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS commentary_cache (key TEXT PRIMARY KEY, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS summaries (
  match_id TEXT NOT NULL REFERENCES matches(id),
  cycle INTEGER NOT NULL,
  innings INTEGER NOT NULL,
  data JSONB NOT NULL,
  PRIMARY KEY (match_id, cycle, innings)
);
CREATE TABLE IF NOT EXISTS push_subscriptions (endpoint TEXT PRIMARY KEY, match_id TEXT NOT NULL, sub JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value JSONB NOT NULL);
