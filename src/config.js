require('dotenv').config();
const path = require('path');

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const DOMAINS_ENV = process.env.ALLOWED_DOMAINS || 'mail.vinxa.in,vinxa.in';
const allowedDomains = DOMAINS_ENV.split(',').map(d => d.trim().toLowerCase()).filter(Boolean);

const defaultOrigins = [
  ...allowedDomains.flatMap(d => [`https://${d}`, `http://${d}`]),
  ...(IS_PRODUCTION ? [] : ['http://localhost:3000', 'http://127.0.0.1:3000'])
];

const CORS_ORIGINS = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map(o => o.trim()).filter(Boolean)
  : defaultOrigins;

const config = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  IS_PRODUCTION,

  // HTTP Web UI & API Port
  PORT: parseInt(process.env.PORT || '3000', 10),

  // SMTP Server Port (2525 inside container mapped from host :25, or 25 directly)
  SMTP_PORT: parseInt(process.env.SMTP_PORT || '2525', 10),
  SMTP_HOST: process.env.SMTP_HOST || '0.0.0.0',

  // Optional TLS certificates for SMTP STARTTLS
  SMTP_TLS_KEY: process.env.SMTP_TLS_KEY || '',
  SMTP_TLS_CERT: process.env.SMTP_TLS_CERT || '',

  // Master Access Password & JWT Signing Secret
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || (IS_PRODUCTION ? '' : 'admin123'),
  JWT_SECRET: process.env.JWT_SECRET || (IS_PRODUCTION ? '' : 'dev-local-jwt-secret-change-in-production'),

  // Configured allowed domains for recipient checking
  ALLOWED_DOMAINS: allowedDomains,
  DEFAULT_DOMAIN: allowedDomains[0] || 'mail.vinxa.in',

  // Allowed CORS origins
  CORS_ORIGINS,

  // Database path
  DB_PATH: process.env.DB_PATH || path.join(__dirname, '..', 'data', 'mailbox.db'),

  // Max email retention (in days, 0 = keep forever)
  EMAIL_RETENTION_DAYS: parseInt(process.env.EMAIL_RETENTION_DAYS || '30', 10),

  // Max incoming email size (in bytes, default 25MB)
  MAX_EMAIL_SIZE: parseInt(process.env.MAX_EMAIL_SIZE || '26214400', 10),

  // Max concurrent SMTP connections
  SMTP_MAX_CLIENTS: parseInt(process.env.SMTP_MAX_CLIENTS || '50', 10)
};

const INSECURE_PASSWORDS = new Set([
  '',
  'admin123',
  'password',
  '123456',
  'changeme',
  'CHANGE_ME_STRONG_PASSWORD'
]);

const INSECURE_SECRETS = new Set([
  '',
  'super-secret-mail-jwt-key-2026-change-me',
  'change-this-to-a-very-secure-random-string',
  'mail-kshitijv-in-secret-token-key-2026',
  'CHANGE_ME_64_CHAR_RANDOM_HEX'
]);

function validateConfig() {
  if (config.ALLOWED_DOMAINS.length === 0) {
    throw new Error('ALLOWED_DOMAINS must contain at least one valid domain.');
  }

  if (config.IS_PRODUCTION) {
    if (INSECURE_PASSWORDS.has(config.ADMIN_PASSWORD) || config.ADMIN_PASSWORD.length < 8) {
      throw new Error('Production startup blocked: set a strong ADMIN_PASSWORD (min 8 chars, not a default) in .env.');
    }
    if (INSECURE_SECRETS.has(config.JWT_SECRET) || config.JWT_SECRET.length < 32) {
      throw new Error('Production startup blocked: set a random JWT_SECRET (min 32 chars) in .env.');
    }
  }
}

config.validateConfig = validateConfig;

module.exports = config;
