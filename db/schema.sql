-- Chasing Paces database schema.
-- Every statement is safe to run again, so `npm run db:migrate` can be repeated.

CREATE TABLE IF NOT EXISTS users (
  id             uuid PRIMARY KEY,
  email          text NOT NULL UNIQUE,
  password_hash  text NOT NULL,
  name           text NOT NULL DEFAULT '',
  preferred_unit text NOT NULL DEFAULT 'km' CHECK (preferred_unit IN ('km', 'mile')),
  music_provider text CHECK (music_provider IN ('spotify', 'apple')),
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Only a hash of each session token is stored, so a leaked table cannot be used to sign in.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS goals (
  user_id      uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  distance     double precision NOT NULL,
  unit         text NOT NULL CHECK (unit IN ('km', 'mile')),
  goal_seconds integer NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS runs (
  id                   uuid PRIMARY KEY,
  user_id              uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  started_at           timestamptz NOT NULL,
  distance_meters      double precision NOT NULL,
  duration_seconds     integer NOT NULL,
  name                 text,
  source               text NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'strava')),
  -- The run's id in the source system (the Strava activity id), used to avoid duplicate imports.
  external_id          text,
  goal_distance_meters double precision,
  goal_seconds         integer,
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, source, external_id)
);

CREATE INDEX IF NOT EXISTS runs_user_started_idx ON runs (user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS strava_connections (
  user_id       uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  athlete_id    text NOT NULL,
  access_token  text NOT NULL,
  refresh_token text NOT NULL,
  expires_at    timestamptz NOT NULL,
  scope         text NOT NULL,
  connected_at  timestamptz NOT NULL DEFAULT now()
);
