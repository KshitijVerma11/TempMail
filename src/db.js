const sqlite3 = require('sqlite3').verbose();
const fs = require('fs');
const path = require('path');
const config = require('./config');

const dbDir = path.dirname(config.DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db = new sqlite3.Database(config.DB_PATH, (err) => {
  if (err) {
    console.error('[DB] Failed to connect to SQLite:', err.message);
  } else {
    console.log(`[DB] Connected to SQLite database at ${config.DB_PATH}`);
  }
});

// Helper for promise queries
const run = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ id: this.lastID, changes: this.changes });
    });
  });
};

const get = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
};

const all = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
};

async function cleanupExpiredEmails() {
  if (!config.EMAIL_RETENTION_DAYS || config.EMAIL_RETENTION_DAYS <= 0) {
    return 0;
  }
  const days = Math.floor(config.EMAIL_RETENTION_DAYS);
  const result = await run(
    `DELETE FROM emails WHERE created_at < datetime('now', ?)`,
    [`-${days} days`]
  );
  if (result.changes > 0) {
    console.log(`[DB] Retention cleanup removed ${result.changes} expired email(s) older than ${days} day(s)`);
  }
  return result.changes;
}

async function initDB() {
  await run(`PRAGMA journal_mode = WAL`);
  await run(`PRAGMA busy_timeout = 5000`);
  await run(`PRAGMA synchronous = NORMAL`);

  await run(`
    CREATE TABLE IF NOT EXISTS emails (
      id TEXT PRIMARY KEY,
      message_id TEXT,
      from_addr TEXT,
      from_name TEXT,
      to_addr TEXT,
      subject TEXT,
      date TEXT,
      text_body TEXT,
      html_body TEXT,
      raw_eml TEXT,
      otp_code TEXT,
      action_links TEXT,
      attachments_json TEXT,
      is_read INTEGER DEFAULT 0,
      size_bytes INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`CREATE INDEX IF NOT EXISTS idx_emails_to ON emails(to_addr)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_emails_created ON emails(created_at DESC)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_emails_otp ON emails(otp_code)`);

  await run(`
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT
    )
  `);

  await cleanupExpiredEmails();
  console.log('[DB] Database schema initialized successfully');
}

function startRetentionScheduler() {
  if (!config.EMAIL_RETENTION_DAYS || config.EMAIL_RETENTION_DAYS <= 0) {
    return null;
  }
  const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
  const timer = setInterval(() => {
    cleanupExpiredEmails().catch((err) => {
      console.error('[DB] Retention cleanup error:', err.message);
    });
  }, SIX_HOURS_MS);
  timer.unref();
  return timer;
}

function closeDB() {
  return new Promise((resolve) => {
    db.close((err) => {
      if (err) {
        console.error('[DB] Error closing SQLite:', err.message);
      }
      resolve();
    });
  });
}

module.exports = {
  db,
  run,
  get,
  all,
  initDB,
  cleanupExpiredEmails,
  startRetentionScheduler,
  closeDB
};
