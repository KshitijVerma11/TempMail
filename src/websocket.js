const WebSocket = require('ws');
const jwt = require('jsonwebtoken');
const config = require('./config');

let wss = null;
let heartbeatInterval = null;
const clients = new Set();

function initWebSocket(server) {
  wss = new WebSocket.Server({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    const token = url.searchParams.get('token');

    if (!token) {
      ws.close(4001, 'Unauthorized: token required');
      return;
    }

    try {
      const decoded = jwt.verify(token, config.JWT_SECRET);
      if (decoded.scope && decoded.scope !== 'ws' && decoded.scope !== 'api') {
        ws.close(4001, 'Unauthorized: invalid token scope');
        return;
      }
    } catch (err) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    clients.add(ws);
    ws.send(JSON.stringify({ type: 'CONNECTED', message: 'Realtime Mail Stream Connected' }));

    ws.on('close', () => {
      clients.delete(ws);
    });

    ws.on('error', (err) => {
      console.error('[WS] Client error:', err.message);
      clients.delete(ws);
    });
  });

  // Periodic heartbeat to clean up dead connections
  heartbeatInterval = setInterval(() => {
    for (const ws of clients) {
      if (ws.isAlive === false) {
        clients.delete(ws);
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);

  wss.on('close', () => {
    if (heartbeatInterval) {
      clearInterval(heartbeatInterval);
      heartbeatInterval = null;
    }
  });

  console.log('[WS] WebSocket server initialized on path /ws (auth enforced)');
}

function broadcastNewEmail(emailData) {
  if (!wss) return;

  const payload = JSON.stringify({
    type: 'NEW_EMAIL',
    email: {
      id: emailData.id,
      from_addr: emailData.from_addr,
      from_name: emailData.from_name,
      to_addr: emailData.to_addr,
      subject: emailData.subject,
      otp_code: emailData.otp_code,
      created_at: emailData.created_at || new Date().toISOString(),
      has_attachments: Boolean(emailData.attachments && emailData.attachments.length > 0)
    }
  });

  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

module.exports = {
  initWebSocket,
  broadcastNewEmail
};
