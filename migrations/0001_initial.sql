-- Akademik Makale Kütüphanesi: MVP veri modeli
-- Her kullanıcı kaydı user_id ile sınırlandırılır. Orijinal PDF ve çeviri dosyaları R2'de tutulur;
-- bu tablolar yalnızca nesne anahtarlarını ve akademik metaveriyi saklar.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, parent_id, name)
);
CREATE INDEX IF NOT EXISTS idx_folders_user ON folders(user_id);

CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT,
  authors TEXT,
  journal TEXT,
  publication_year INTEGER,
  doi TEXT,
  abstract TEXT,
  keywords TEXT,
  original_filename TEXT NOT NULL,
  original_object_key TEXT NOT NULL,
  original_sha256 TEXT NOT NULL,
  translated_object_key TEXT,
  translation_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (translation_status IN ('not_started','queued','processing','completed','partial','failed')),
  page_count INTEGER,
  metadata_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (metadata_status IN ('pending','extracted','needs_review','failed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, original_sha256)
);
CREATE INDEX IF NOT EXISTS idx_articles_user_created ON articles(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_user_doi ON articles(user_id, doi);

CREATE TABLE IF NOT EXISTS article_folders (
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(article_id, folder_id)
);
CREATE INDEX IF NOT EXISTS idx_article_folders_user ON article_folders(user_id, folder_id);

CREATE TABLE IF NOT EXISTS processing_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL CHECK (job_type IN ('pdf_extract','ocr','translate','export_pdf')),
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','processing','completed','partial','failed','cancelled')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  total_pages INTEGER,
  processed_pages INTEGER NOT NULL DEFAULT 0,
  warning_json TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_jobs_user_status ON processing_jobs(user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS article_notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  page_number INTEGER,
  section_title TEXT,
  selected_text TEXT,
  note_text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_notes_user_article ON article_notes(user_id, article_id);
