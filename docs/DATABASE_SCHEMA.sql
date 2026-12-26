-- Reference PostgreSQL migration schema for self-hosted deployments.
-- Primary live cloud persistence in this build runs on Cloud Firestore with security rules.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  display_name VARCHAR(120) NOT NULL,
  language VARCHAR(8) NOT NULL DEFAULT 'en',
  theme VARCHAR(16) NOT NULL DEFAULT 'light',
  default_provider VARCHAR(32) NOT NULL DEFAULT 'gemini',
  default_model VARCHAR(100) NOT NULL DEFAULT 'gemini-helium',
  retention_days INT NOT NULL DEFAULT 90,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_private_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email VARCHAR(200) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(160) NOT NULL,
  active_provider VARCHAR(32) NOT NULL,
  active_model VARCHAR(100) NOT NULL,
  language VARCHAR(12) NOT NULL DEFAULT 'en',
  message_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  provider VARCHAR(32) NOT NULL,
  model VARCHAR(100) NOT NULL,
  sources_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ocr_documents (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(180) NOT NULL,
  source_file_name VARCHAR(240) NOT NULL,
  source_mime_type VARCHAR(120) NOT NULL,
  detected_language VARCHAR(12) NOT NULL,
  direction VARCHAR(8) NOT NULL CHECK (direction IN ('rtl', 'ltr')),
  plain_text TEXT NOT NULL,
  fidelity_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE workspace_files (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(240) NOT NULL,
  mime_type VARCHAR(140) NOT NULL,
  category VARCHAR(32) NOT NULL,
  size_bytes BIGINT NOT NULL,
  origin VARCHAR(24) NOT NULL,
  format VARCHAR(24) NOT NULL,
  sha256 CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
