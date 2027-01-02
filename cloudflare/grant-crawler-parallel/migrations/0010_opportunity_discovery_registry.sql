ALTER TABLE grant_opportunities ADD COLUMN opportunity_type TEXT NOT NULL DEFAULT 'grant_funding';
ALTER TABLE grant_opportunities ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'pending_official_verification';
ALTER TABLE grant_opportunities ADD COLUMN last_discovery_check_at TEXT;

CREATE INDEX IF NOT EXISTS idx_unverified_user_submitted_leads
  ON grant_opportunities(verification_status, discovery_engine, last_discovery_check_at, first_seen_at);

CREATE TABLE IF NOT EXISTS grant_source_registry (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  source_type TEXT NOT NULL DEFAULT 'donor',
  region TEXT NOT NULL DEFAULT 'Africa',
  focus TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'rejected')),
  submitted_by_uid TEXT NOT NULL,
  submitted_by_email TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_scanned_at TEXT,
  last_status TEXT NOT NULL DEFAULT 'pending',
  last_error TEXT,
  items_found INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_grant_source_registry_scan_queue
  ON grant_source_registry(status, last_scanned_at, created_at);

CREATE TABLE IF NOT EXISTS grant_opportunity_source_evidence (
  id TEXT PRIMARY KEY,
  opportunity_id TEXT NOT NULL,
  discovery_engine TEXT NOT NULL,
  source_name TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL,
  original_url TEXT NOT NULL,
  search_query TEXT,
  published_at TEXT,
  evidence_text TEXT,
  submitted_by_uid TEXT,
  first_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(opportunity_id, source_url, discovery_engine)
);
CREATE INDEX IF NOT EXISTS idx_opportunity_source_evidence_opportunity
  ON grant_opportunity_source_evidence(opportunity_id, last_seen_at DESC);
