const { simpleParser } = require('mailparser');
const { v4: uuidv4 } = require('uuid');

/**
 * Enhanced OTP & Verification Code Extractor
 */
function extractOtp(text, html, subject) {
  if (!text && !html && !subject) return null;

  const combinedContent = [
    subject || '',
    text || '',
    (html || '').replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
               .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
               .replace(/<[^>]+>/g, ' ')
  ].join('\n');

  // Specific contextual regex patterns (Highest accuracy)
  const contextualPatterns = [
    /(?:verification|security|confirmation|authorization|login|access|one-time|otp|pin|auth|secret|passcode|pass)\s*(?:code|pin|number|key|password)?\s*(?:is|:|-|\b)\s*([0-9]{4,8})\b/i,
    /(?:code|otp|pin|passcode)\s*[:=]\s*([0-9]{4,8})\b/i,
    /(?:enter|use|input)\s+(?:code|the following code)?\s*[:\s]*([0-9]{4,8})\b/i,
    /(?:is your (?:temporary )?(?:verification|security|confirmation) code:?)\s*([0-9]{4,8})\b/i,
    /\b([0-9]{3}[-\s][0-9]{3})\b/, // e.g. 123-456 or 123 456
    /\b([A-Z0-9]{6,8})\b/ // e.g. Alphanumeric 6-8 chars like G-123456 or ABC123
  ];

  for (const pattern of contextualPatterns) {
    const match = combinedContent.match(pattern);
    if (match && match[1]) {
      const cleaned = match[1].replace(/[-\s]/g, '').trim();
      // Ensure it's not a common year (e.g., 2024, 2025, 2026) or standard phone prefix
      if (cleaned.length >= 4 && cleaned.length <= 8 && !['2024', '2025', '2026', '2027'].includes(cleaned)) {
        return cleaned;
      }
    }
  }

  // Check subject line specifically for standalone 4-6 digit numbers
  if (subject) {
    const subMatch = subject.match(/\b([0-9]{4,8})\b/);
    if (subMatch && !['2024', '2025', '2026'].includes(subMatch[1])) {
      return subMatch[1];
    }
  }

  return null;
}

/**
 * Extract verification / action links (e.g. Confirm email, Reset password)
 */
function extractActionLinks(html, text) {
  const links = [];
  const linkRegex = /<a\s+(?:[^>]*?\s+)?href=["'](https?:\/\/[^"']+)["'][^>]*>(.*?)<\/a>/gi;
  let match;

  if (html) {
    while ((match = linkRegex.exec(html)) !== null) {
      const url = match[1];
      const anchorText = match[2].replace(/<[^>]+>/g, '').trim();

      const isAction = /(verify|confirm|activate|validate|reset|approve|join|login|click here)/i.test(anchorText) ||
                       /(verify|confirm|activation|token|auth|reset)/i.test(url);

      if (isAction && !links.some(l => l.url === url)) {
        links.push({
          url,
          text: anchorText || 'Action Link'
        });
      }
    }
  }

  // Check plain text for links if no HTML links found
  if (links.length === 0 && text) {
    const rawUrlRegex = /(https?:\/\/[^\s<>"']+)/gi;
    let urlMatch;
    while ((urlMatch = rawUrlRegex.exec(text)) !== null) {
      const url = urlMatch[1];
      if (/(verify|confirm|activate|token|reset)/i.test(url) && !links.some(l => l.url === url)) {
        links.push({
          url,
          text: 'Verification Link'
        });
      }
    }
  }

  return links.slice(0, 5); // Limit to top 5 relevant links
}

/**
 * Parse Raw EML Stream / Buffer
 */
async function parseEmailStream(streamOrBuffer) {
  const parsed = await simpleParser(streamOrBuffer);

  // Extract from
  const fromAddr = parsed.from && parsed.from.value && parsed.from.value[0] ? parsed.from.value[0].address : 'unknown@unknown.com';
  const fromName = parsed.from && parsed.from.value && parsed.from.value[0] ? (parsed.from.value[0].name || fromAddr) : 'Unknown Sender';

  // Extract primary recipient
  let toAddr = '';
  if (parsed.to) {
    if (Array.isArray(parsed.to.value) && parsed.to.value.length > 0) {
      toAddr = parsed.to.value[0].address;
    } else if (parsed.to.text) {
      toAddr = parsed.to.text;
    }
  }

  const subject = parsed.subject || '(No Subject)';
  const date = parsed.date ? parsed.date.toISOString() : new Date().toISOString();
  const textBody = parsed.text || '';
  const htmlBody = parsed.html || null;

  // Smart OTP & Action links
  const otpCode = extractOtp(textBody, htmlBody, subject);
  const actionLinks = extractActionLinks(htmlBody, textBody);

  // Attachments processing
  const attachments = (parsed.attachments || []).map(att => {
    return {
      filename: att.filename || `attachment-${uuidv4().slice(0, 8)}`,
      contentType: att.contentType || 'application/octet-stream',
      size: att.size || (att.content ? att.content.length : 0),
      contentBase64: att.content ? att.content.toString('base64') : null,
      cid: att.cid || null
    };
  });

  return {
    messageId: parsed.messageId || uuidv4(),
    fromAddr,
    fromName,
    toAddr: toAddr.toLowerCase().trim(),
    subject,
    date,
    textBody,
    htmlBody,
    otpCode,
    actionLinks,
    attachments
  };
}

module.exports = {
  parseEmailStream,
  extractOtp,
  extractActionLinks
};
