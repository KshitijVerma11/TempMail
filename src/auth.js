const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const config = require('./config');
const { get, run } = require('./db');

async function getStoredPasswordHash() {
  const row = await get('SELECT value FROM system_settings WHERE key = ?', ['admin_password_hash']);
  if (row && row.value) {
    return row.value;
  }
  const defaultHash = bcrypt.hashSync(config.ADMIN_PASSWORD, 12);
  await run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', ['admin_password_hash', defaultHash]);
  return defaultHash;
}

async function verifyPassword(inputPassword) {
  if (!inputPassword || typeof inputPassword !== 'string') return false;
  const hash = await getStoredPasswordHash();
  return bcrypt.compareSync(inputPassword, hash);
}

async function updatePassword(newPassword) {
  if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 8) {
    throw new Error('Password must be at least 8 characters');
  }
  const newHash = bcrypt.hashSync(newPassword, 12);
  await run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', ['admin_password_hash', newHash]);
  return true;
}

function generateToken(payload = { user: 'owner' }, expiresIn = '7d') {
  return jwt.sign({ ...payload, scope: payload.scope || 'api' }, config.JWT_SECRET, { expiresIn });
}

function generateWsToken() {
  return jwt.sign({ user: 'admin', scope: 'ws' }, config.JWT_SECRET, { expiresIn: '60s' });
}

function requireAuth(req, res, next) {
  let token = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  }

  if (!token) {
    return res.status(401).json({ success: false, error: 'Unauthorized: Authentication token required' });
  }

  try {
    const decoded = jwt.verify(token, config.JWT_SECRET);
    if (decoded.scope && decoded.scope !== 'api') {
      return res.status(401).json({ success: false, error: 'Invalid token scope' });
    }
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, error: 'Invalid or expired session token' });
  }
}

module.exports = {
  verifyPassword,
  updatePassword,
  generateToken,
  generateWsToken,
  requireAuth
};
