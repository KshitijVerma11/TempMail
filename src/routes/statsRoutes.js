const express = require('express');
const router = express.Router();
const config = require('../config');
const { all, get } = require('../db');
const { requireAuth } = require('../auth');

router.use(requireAuth);

// GET /api/stats
router.get('/', async (req, res) => {
  try {
    const totalRow = await get(`SELECT COUNT(*) as count FROM emails`);
    const unreadRow = await get(`SELECT COUNT(*) as count FROM emails WHERE is_read = 0`);
    
    // Top active mailboxes
    const mailboxes = await all(`
      SELECT to_addr as address, COUNT(*) as count, 
             SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) as unread_count,
             MAX(created_at) as last_activity
      FROM emails 
      GROUP BY to_addr 
      ORDER BY last_activity DESC 
      LIMIT 20
    `);

    // Latest OTPs for quick reference
    const recentOtps = await all(`
      SELECT id, to_addr, from_name, from_addr, subject, otp_code, created_at
      FROM emails
      WHERE otp_code IS NOT NULL AND otp_code != ''
      ORDER BY created_at DESC
      LIMIT 5
    `);

    return res.json({
      success: true,
      stats: {
        totalEmails: totalRow ? totalRow.count : 0,
        unreadEmails: unreadRow ? unreadRow.count : 0,
        allowedDomains: config.ALLOWED_DOMAINS,
        defaultDomain: config.DEFAULT_DOMAIN,
        smtpPort: config.SMTP_PORT,
        activeMailboxes: mailboxes,
        recentOtps
      }
    });
  } catch (err) {
    console.error('[API] Error fetching stats:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve stats' });
  }
});

module.exports = router;
