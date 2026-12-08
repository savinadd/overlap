import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function openDatabase() {
  const dbPath = process.env.DB_PATH
    ? resolve(process.env.DB_PATH)
    : fileURLToPath(new URL('../data/app.sqlite', import.meta.url));
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, start INTEGER NOT NULL,
      end INTEGER NOT NULL, duration INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS guests (
      id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id),
      name TEXT NOT NULL, token TEXT NOT NULL UNIQUE, windows TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE IF NOT EXISTS reactions (
      event_id TEXT NOT NULL REFERENCES events(id), guest_id TEXT NOT NULL REFERENCES guests(id),
      emoji TEXT NOT NULL, PRIMARY KEY (event_id, guest_id, emoji)
    );
  `);
  if (!db.prepare('PRAGMA table_info(events)').all().some(column => column.name === 'image')) {
    db.exec('ALTER TABLE events ADD COLUMN image BLOB');
  }
  if (!db.prepare('PRAGMA table_info(events)').all().some(column => column.name === 'owner_hash')) {
    db.exec('ALTER TABLE events ADD COLUMN owner_hash TEXT');
  }
  if (!db.prepare('PRAGMA table_info(events)').all().some(column => column.name === 'owner_guest_id')) {
    db.exec('ALTER TABLE events ADD COLUMN owner_guest_id TEXT');
  }
  for (const column of ['final_start', 'final_end']) {
    if (!db.prepare('PRAGMA table_info(events)').all().some(field => field.name === column)) {
      db.exec(`ALTER TABLE events ADD COLUMN ${column} INTEGER`);
    }
  }
  for (const column of ['location', 'note']) {
    if (!db.prepare('PRAGMA table_info(events)').all().some(field => field.name === column)) {
      db.exec(`ALTER TABLE events ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
    }
  }
  return {
    prepare: db.prepare.bind(db),
    batch(statements) {
      db.exec('BEGIN');
      try {
        for (const [sql, args] of statements) db.prepare(sql).run(...args);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: db.close.bind(db),
  };
}
