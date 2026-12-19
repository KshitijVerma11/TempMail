const http = require('http');
const express = require('express');
const cors = require('cors');
const path = require('path');
const config = require('./config');
const { initDB, get, startRetentionScheduler, closeDB } = require('./db');
const { initWebSocket } = require('./websocket');
const { startSmtpServer } = require('./smtp');

const authRoutes = require('./routes/authRoutes');
const mailRoutes = require('./routes/mailRoutes');
const statsRoutes = require('./routes/statsRoutes');

const app = express();
const server = http.createServer(app);

// Trust reverse proxy (Caddy / Nginx / Cloudflare) for accurate req.ip
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Restricted CORS (allows same-host origin or configured CORS_ORIGINS)
app.use(cors((req, callback) => {
  const origin = req.header('Origin');
  if (!origin) {
    return callback(null, { origin: false });
  }
  const host = req.get('host');
  const sameHostOrigins = host ? [`https://${host}`, `http://${host}`] : [];
  if (config.CORS_ORIGINS.includes(origin) || sameHostOrigins.includes(origin)) {
    return callback(null, { origin: true });
  }
  return callback(null, { origin: false });
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health check endpoint for Docker / reverse proxy
app.get('/health', async (req, res) => {
  try {
    await get('SELECT 1 as ok');
    return res.json({
      ok: true,
      status: 'healthy',
      uptimeSeconds: Math.floor(process.uptime()),
      smtpPort: config.SMTP_PORT
    });
  } catch (err) {
    return res.status(503).json({ ok: false, status: 'unhealthy' });
  }
});

// Serve static frontend
app.use(express.static(path.join(__dirname, '..', 'public')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/emails', mailRoutes);
app.use('/api/stats', statsRoutes);

// Catch-all route to serve SPA frontend
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ success: false, error: 'Endpoint not found' });
  }
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// Fallback JSON error handler
app.use((err, req, res, next) => {
  console.error('[HTTP] Unhandled error:', err.message);
  if (res.headersSent) return next(err);
  return res.status(err.status || 500).json({ success: false, error: 'Internal server error' });
});

let smtpServer = null;
let retentionTimer = null;

async function shutdown(signal) {
  console.log(`\n[System] Received ${signal}, shutting down gracefully...`);
  if (retentionTimer) clearInterval(retentionTimer);
  if (smtpServer) {
    await new Promise(resolve => smtpServer.close(resolve));
  }
  await new Promise(resolve => server.close(resolve));
  await closeDB();
  process.exit(0);
}

// Startup sequence
async function bootstrap() {
  try {
    config.validateConfig();

    await initDB();
    retentionTimer = startRetentionScheduler();

    initWebSocket(server);

    server.listen(config.PORT, () => {
      console.log(`===================================================`);
      console.log(`🚀 Web Interface & API: Port ${config.PORT} (${config.NODE_ENV})`);
      console.log(`📧 Configured Domains:   ${config.ALLOWED_DOMAINS.join(', ')}`);
      console.log(`🧹 Retention Policy:     ${config.EMAIL_RETENTION_DAYS > 0 ? `${config.EMAIL_RETENTION_DAYS} days` : 'Forever'}`);
      console.log(`===================================================`);
    });

    smtpServer = startSmtpServer();

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    console.error('Fatal initialization error:', err.message);
    process.exit(1);
  }
}

bootstrap();
