CREATE TABLE IF NOT EXISTS kleja.profile (
  did text PRIMARY KEY,
  record jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS kleja.request (
  did text NOT NULL,
  rkey text NOT NULL,
  record jsonb NOT NULL,
  PRIMARY KEY (did, rkey)
);

CREATE TABLE IF NOT EXISTS kleja.publication (
  did text PRIMARY KEY,
  rkey text NOT NULL,
  record jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS kleja.verification (
  rkey text PRIMARY KEY,
  record jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS kleja.rotten (
  did text PRIMARY KEY,
  exp timestamptz
);

CREATE TABLE IF NOT EXISTS kleja.label_cursor (
  id boolean PRIMARY KEY DEFAULT true,
  seq bigint NOT NULL
);

