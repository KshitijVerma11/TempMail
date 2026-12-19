const express = require('express');
const router = express.Router();
const { all, get, run } = require('../db');
const { requireAuth } = require('../auth');

// All email routes require authentication
router.use(requireAuth);

function extractRawHeaders(rawEml) {
  if (!rawEml) return '';
  const crlfIdx = rawEml.indexOf('\r\n\r\n');
  const lfIdx = rawEml.indexOf('\n\n');
  let splitIdx = -1;
  if (crlfIdx !== -1 && lfIdx !== -1) {
    splitIdx = Math.min(crlfIdx, lfIdx);
  } else {
    splitIdx = Math.max(crlfIdx, lfIdx);
  }
  return splitIdx !== -1 ? rawEml.slice(0, splitIdx) : rawEml.slice(0, 8192);
}

// GET /api/emails
router.get('/', async (req, res) => {
  try {
    const { mailbox, search } = req.query;
    const rawLimit = parseInt(req.query.limit, 10);
    const rawOffset = parseInt(req.query.offset, 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50;
    const offset = Number.isFinite(rawOffset) ? Math.max(rawOffset, 0) : 0;

    let query = `
      SELECT id, message_id, from_addr, from_name, to_addr, subject,
             date, otp_code, action_links, attachments_json, is_read, size_bytes, created_at
      FROM emails
      WHERE 1=1
    `;
    const params = [];

    if (mailbox && mailbox.toLowerCase() !== 'all') {
      query += ` AND LOWER(to_addr) = ?`;
      params.push(mailbox.toLowerCase().trim());
    }

    if (search) {
      query += ` AND (
        LOWER(subject) LIKE ? OR
        LOWER(from_addr) LIKE ? OR
        LOWER(from_name) LIKE ? OR
        LOWER(to_addr) LIKE ? OR
        otp_code LIKE ? OR
        LOWER(text_body) LIKE ?
      )`;
      const s = `%${String(search).toLowerCase().trim()}%`;
      params.push(s, s, s, s, s, s);
    }

    query += ` ORDER BY created_at DESC LIMIT ? OFFSET ?`;
    params.push(limit, offset);

    const rows = await all(query, params);

    const formatted = rows.map(row => {
      let attachmentsCount = 0;
      try {
        const att = JSON.parse(row.attachments_json || '[]');
        attachmentsCount = Array.isArray(att) ? att.length : 0;
      } catch (e) {}

      let links = [];
      try {
        links = JSON.parse(row.action_links || '[]');
      } catch (e) {}

      return {
        id: row.id,
        messageId: row.message_id,
        fromAddr: row.from_addr,
        fromName: row.from_name,
        toAddr: row.to_addr,
        subject: row.subject || '(No Subject)',
        date: row.date,
        otpCode: row.otp_code,
        actionLinks: links,
        attachmentsCount,
        isRead: Boolean(row.is_read),
        sizeBytes: row.size_bytes,
        createdAt: row.created_at
      };
    });

    return res.json({ success: true, emails: formatted });
  } catch (err) {
    console.error('[API] Error fetching emails:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve emails' });
  }
});

// GET /api/emails/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const email = await get(`SELECT * FROM emails WHERE id = ?`, [id]);
    if (!email) {
      return res.status(404).json({ success: false, error: 'Email not found' });
    }

    await run(`UPDATE emails SET is_read = 1 WHERE id = ?`, [id]);

    let attachments = [];
    try {
      attachments = JSON.parse(email.attachments_json || '[]');
      attachments = attachments.map((a, idx) => ({
        index: idx,
        filename: a.filename,
        contentType: a.contentType,
        size: a.size,
        hasBase64: Boolean(a.contentBase64)
      }));
    } catch (e) {}

    let actionLinks = [];
    try {
      actionLinks = JSON.parse(email.action_links || '[]');
    } catch (e) {}

    return res.json({
      success: true,
      email: {
        id: email.id,
        messageId: email.message_id,
        fromAddr: email.from_addr,
        fromName: email.from_name,
        toAddr: email.to_addr,
        subject: email.subject,
        date: email.date,
        textBody: email.text_body,
        htmlBody: email.html_body,
        rawHeaders: extractRawHeaders(email.raw_eml),
        otpCode: email.otp_code,
        actionLinks,
        attachments,
        isRead: 1,
        sizeBytes: email.size_bytes,
        createdAt: email.created_at
      }
    });
  } catch (err) {
    console.error('[API] Error fetching email detail:', err);
    return res.status(500).json({ success: false, error: 'Failed to load email details' });
  }
});

// GET /api/emails/:id/raw (Download .eml file)
router.get('/:id/raw', async (req, res) => {
  try {
    const { id } = req.params;
    const email = await get(`SELECT raw_eml, subject FROM emails WHERE id = ?`, [id]);
    if (!email || !email.raw_eml) {
      return res.status(404).json({ success: false, error: 'Raw email content not found' });
    }

    const safeFilename = (email.subject || 'message')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 50);

    res.setHeader('Content-Type', 'message/rfc822');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}-${id.slice(0, 8)}.eml"`);
    return res.send(email.raw_eml);
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to export raw email' });
  }
});

// GET /api/emails/:id/attachments/:index
router.get('/:id/attachments/:index', async (req, res) => {
  try {
    const { id, index } = req.params;
    const email = await get(`SELECT attachments_json FROM emails WHERE id = ?`, [id]);
    if (!email) {
      return res.status(404).json({ success: false, error: 'Email not found' });
    }

    const attachments = JSON.parse(email.attachments_json || '[]');
    const attIndex = parseInt(index, 10);
    const att = Number.isFinite(attIndex) ? attachments[attIndex] : null;
    if (!att || !att.contentBase64) {
      return res.status(404).json({ success: false, error: 'Attachment not found' });
    }

    const rawName = att.filename || 'attachment';
    const asciiName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const buffer = Buffer.from(att.contentBase64, 'base64');

    res.setHeader('Content-Type', att.contentType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(rawName)}`
    );
    return res.send(buffer);
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to download attachment' });
  }
});

// DELETE /api/emails/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await run(`DELETE FROM emails WHERE id = ?`, [id]);
    return res.json({ success: true, message: 'Email deleted successfully' });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to delete email' });
  }
});

// DELETE /api/emails (Clear mailbox or all)
router.delete('/', async (req, res) => {
  try {
    const { mailbox } = req.query;
    if (mailbox && mailbox.toLowerCase() !== 'all') {
      await run(`DELETE FROM emails WHERE LOWER(to_addr) = ?`, [mailbox.toLowerCase().trim()]);
    } else {
      await run(`DELETE FROM emails`);
    }
    return res.json({ success: true, message: 'Emails deleted successfully' });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to clear emails' });
  }
});

module.exports = router;
