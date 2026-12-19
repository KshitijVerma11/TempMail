const fs = require('fs');
const { SMTPServer } = require('smtp-server');
const { v4: uuidv4 } = require('uuid');
const config = require('./config');
const { parseEmailStream } = require('./parser');
const { run } = require('./db');
const { broadcastNewEmail } = require('./websocket');

function isAllowedRecipient(recipientAddress) {
  if (!recipientAddress) return false;
  const parts = recipientAddress.toLowerCase().trim().split('@');
  if (parts.length !== 2) return false;
  const domain = parts[1];

  return config.ALLOWED_DOMAINS.some(allowed =>
    domain === allowed || domain.endsWith('.' + allowed)
  );
}

function startSmtpServer() {
  const serverOptions = {
    authOptional: true,
    disabledCommands: ['AUTH'],
    size: config.MAX_EMAIL_SIZE,
    maxClients: config.SMTP_MAX_CLIENTS,
    socketTimeout: 60000,
    closeTimeout: 15000,
    banner: `${config.DEFAULT_DOMAIN} ESMTP TempMail Service Ready`,

    // Validate recipient
    onRcptTo(address, session, callback) {
      const recipient = address.address;
      if (isAllowedRecipient(recipient)) {
        return callback();
      }
      console.warn(`[SMTP] Rejected recipient: ${recipient}`);
      return callback(new Error(`Relay access denied for domain in ${recipient}`));
    },

    // Handle incoming stream
    onData(stream, session, callback) {
      const chunks = [];
      let totalBytes = 0;
      let aborted = false;

      stream.on('data', (chunk) => {
        chunks.push(chunk);
        totalBytes += chunk.length;
        if (totalBytes > config.MAX_EMAIL_SIZE) {
          aborted = true;
          stream.destroy(new Error('Message exceeded maximum allowed size'));
        }
      });

      stream.on('end', async () => {
        if (aborted) return;

        try {
          const rawBuffer = Buffer.concat(chunks);
          const rawEml = rawBuffer.toString('utf8');
          const parsed = await parseEmailStream(rawBuffer);

          // Prefer an allowed envelope recipient so Bcc/multi-recipient mail lands in the right mailbox
          const envelopeAllowed = (session.envelope && Array.isArray(session.envelope.rcptTo))
            ? session.envelope.rcptTo
              .map(r => (r.address || '').toLowerCase().trim())
              .filter(addr => isAllowedRecipient(addr))
            : [];

          let recipient = parsed.toAddr;
          if (!isAllowedRecipient(recipient) && envelopeAllowed.length > 0) {
            recipient = envelopeAllowed[0];
          } else if (!recipient && envelopeAllowed.length > 0) {
            recipient = envelopeAllowed[0];
          }

          const emailId = uuidv4();
          const attachmentsJson = JSON.stringify(parsed.attachments || []);
          const actionLinksJson = JSON.stringify(parsed.actionLinks || []);

          await run(`
            INSERT INTO emails (
              id, message_id, from_addr, from_name, to_addr, subject,
              date, text_body, html_body, raw_eml, otp_code, action_links,
              attachments_json, is_read, size_bytes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, datetime('now'))
          `, [
            emailId,
            parsed.messageId,
            parsed.fromAddr,
            parsed.fromName,
            recipient,
            parsed.subject,
            parsed.date,
            parsed.textBody,
            parsed.htmlBody,
            rawEml,
            parsed.otpCode,
            actionLinksJson,
            attachmentsJson,
            totalBytes
          ]);

          console.log(`[SMTP] Stored email #${emailId} -> ${recipient} from ${parsed.fromAddr}`);

          broadcastNewEmail({
            id: emailId,
            from_addr: parsed.fromAddr,
            from_name: parsed.fromName,
            to_addr: recipient,
            subject: parsed.subject,
            otp_code: parsed.otpCode,
            created_at: new Date().toISOString(),
            attachments: parsed.attachments
          });

          callback(null, 'OK: Message accepted for delivery');
        } catch (err) {
          console.error('[SMTP] Error processing incoming mail:', err);
          callback(new Error('Internal server error processing email'));
        }
      });

      stream.on('error', (err) => {
        console.error('[SMTP] Stream error:', err.message);
        callback(err);
      });
    }
  };

  // Enable STARTTLS automatically if TLS certs are provided
  if (config.SMTP_TLS_KEY && config.SMTP_TLS_CERT) {
    if (fs.existsSync(config.SMTP_TLS_KEY) && fs.existsSync(config.SMTP_TLS_CERT)) {
      serverOptions.key = fs.readFileSync(config.SMTP_TLS_KEY);
      serverOptions.cert = fs.readFileSync(config.SMTP_TLS_CERT);
      console.log('[SMTP] STARTTLS enabled with provided certificate');
    } else {
      console.warn('[SMTP] SMTP_TLS_KEY or SMTP_TLS_CERT path not found; starting without STARTTLS');
    }
  }

  const server = new SMTPServer(serverOptions);

  server.listen(config.SMTP_PORT, config.SMTP_HOST, () => {
    console.log(`[SMTP] Ingestion Server listening on ${config.SMTP_HOST}:${config.SMTP_PORT}`);
    console.log(`[SMTP] Allowed Domains: ${config.ALLOWED_DOMAINS.join(', ')}`);
  });

  server.on('error', (err) => {
    console.error(`[SMTP] Server Error: ${err.message}`);
    if (err.code === 'EACCES') {
      console.error(`[SMTP] Binding to port ${config.SMTP_PORT} requires elevated privileges. Use SMTP_PORT=2525 inside Docker and map 25:2525.`);
    }
  });

  return server;
}

module.exports = {
  startSmtpServer,
  isAllowedRecipient
};
