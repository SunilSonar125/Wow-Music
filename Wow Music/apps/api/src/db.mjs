import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH, SCHEMA_SQLITE_PATH } from './config.mjs';

let instance = null;

export function getDb(customPath) {
  const target = customPath || DB_PATH;
  if (instance && instance.__path === target) return instance;
  if (target !== ':memory:') {
    fs.mkdirSync(path.dirname(target), { recursive: true });
  }
  const db = new DatabaseSync(target);
  const schema = fs.readFileSync(SCHEMA_SQLITE_PATH, 'utf8');
  db.exec(schema);
  runSafeMigrations(db);
  db.__path = target;
  if (!customPath) instance = db;
  return db;
}

function runSafeMigrations(db) {
  const ensureColumn = (table, column, definition) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    if (cols.length > 0 && !cols.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };
  ensureColumn('users', 'phone', 'TEXT');
  ensureColumn('albums', 'language', "TEXT NOT NULL DEFAULT 'English'");
  ensureColumn('tracks', 'language', "TEXT NOT NULL DEFAULT 'English'");
  ensureColumn('tracks', 'source_type', "TEXT NOT NULL DEFAULT 'tune'");
  ensureColumn('tracks', 'file_path', 'TEXT');
  ensureColumn('user_preferences', 'preferred_languages', "TEXT NOT NULL DEFAULT '[]'");
  db.exec('CREATE INDEX IF NOT EXISTS idx_tracks_language ON tracks (language)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_otp_identifier ON otp_codes (identifier, created_at DESC)');
  // Ensure the seeded demo owner has admin access for local dashboard management
  db.prepare("UPDATE users SET role = 'admin' WHERE id = 'usr-demo-001' AND role != 'admin'").run();
}

export function closeDb() {
  if (instance) {
    instance.close();
    instance = null;
  }
}

export function safeJsonParse(raw, fallback) {
  if (typeof raw !== 'string' || !raw.length) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
