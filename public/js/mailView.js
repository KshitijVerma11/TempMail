// ==========================================================================
// Email Detail & Format Rendering Component
// ==========================================================================

let currentEmailData = null;

function sanitizeEmailHtml(rawHtml) {
  if (!rawHtml) return '';
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  // Remove executable/dangerous elements
  const blockedTags = 'script, iframe, object, embed, applet, base, form, meta[http-equiv="refresh"]';
  doc.querySelectorAll(blockedTags).forEach(el => el.remove());

  // Strip inline event handlers and dangerous URI schemes
  doc.querySelectorAll('*').forEach(el => {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if ((name === 'href' || name === 'src' || name === 'xlink:href') &&
                 (val.startsWith('javascript:') || val.startsWith('vbscript:') || val.startsWith('data:text/html'))) {
        el.removeAttribute(attr.name);
      }
    }
  });

  return doc.body ? doc.body.innerHTML : '';
}

async function downloadProtectedFile(url, fallbackFilename) {
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${getAuthToken()}` }
    });
    if (!res.ok) {
      throw new Error(`Download failed (${res.status})`);
    }
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fallbackFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
  } catch (err) {
    showToast('Failed to download file', 'error');
  }
}

function renderEmailDetail(email) {
  currentEmailData = email;

  // Toggle state views
  document.getElementById('noSelectionState').classList.add('hidden');
  document.getElementById('detailContentWrap').classList.remove('hidden');

  // Metadata
  document.getElementById('detailSubject').textContent = email.subject || '(No Subject)';
  document.getElementById('detailFromName').textContent = email.fromName || email.fromAddr;
  document.getElementById('detailFromAddr').textContent = `<${email.fromAddr}>`;
  document.getElementById('detailToAddr').textContent = email.toAddr;
  document.getElementById('detailDate').textContent = new Date(email.date || email.createdAt).toLocaleString();

  // Avatar initial
  const initial = ((email.fromName || email.fromAddr || '?').trim()[0] || '?').toUpperCase();
  document.getElementById('senderAvatar').textContent = initial;

  // Smart OTP Banner
  const otpBanner = document.getElementById('otpHighlightBanner');
  if (email.otpCode) {
    document.getElementById('otpValueDisplay').textContent = email.otpCode;
    otpBanner.classList.remove('hidden');
  } else {
    otpBanner.classList.add('hidden');
  }

  // Quick Action Links
  const actionStrip = document.getElementById('actionLinksStrip');
  const actionList = document.getElementById('actionLinksList');
  if (email.actionLinks && email.actionLinks.length > 0) {
    actionList.innerHTML = '';
    email.actionLinks.forEach(link => {
      if (!/^https?:\/\//i.test(link.url || '')) return;
      const a = document.createElement('a');
      a.className = 'action-link-btn';
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = link.text;
      actionList.appendChild(a);
    });
    if (actionList.children.length > 0) {
      actionStrip.classList.remove('hidden');
    } else {
      actionStrip.classList.add('hidden');
    }
  } else {
    actionStrip.classList.add('hidden');
  }

  // Attachments (downloaded via Authorization header instead of URL token)
  const attachWrap = document.getElementById('detailAttachmentsWrap');
  const attachChips = document.getElementById('attachmentsChips');
  if (email.attachments && email.attachments.length > 0) {
    document.getElementById('attachmentsCount').textContent = email.attachments.length;
    attachChips.innerHTML = '';
    email.attachments.forEach(att => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'attachment-chip';
      chip.onclick = () => downloadProtectedFile(
        `/api/emails/${email.id}/attachments/${att.index}`,
        att.filename || `attachment-${att.index}`
      );

      const sizeKb = (att.size / 1024).toFixed(1);
      chip.innerHTML = `<i data-lucide="file"></i> <span>${escapeHtml(att.filename)} (${sizeKb} KB)</span>`;
      attachChips.appendChild(chip);
    });
    attachWrap.classList.remove('hidden');
  } else {
    attachWrap.classList.add('hidden');
  }

  // Inject sanitized HTML into strict isolated sandboxed iframe via srcdoc
  const iframe = document.getElementById('emailHtmlFrame');
  const bodyContent = email.htmlBody
    ? sanitizeEmailHtml(email.htmlBody)
    : `<pre style="white-space: pre-wrap; font-family: inherit;">${escapeHtml(email.textBody || 'No text content')}</pre>`;

  const safeHtml = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <base target="_blank" rel="noopener noreferrer">
    <style>
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        color: #1e293b;
        background: #ffffff;
        margin: 16px;
        line-height: 1.5;
      }
      img { max-width: 100% !important; height: auto !important; }
      a { color: #4f46e5; }
      table { max-width: 100% !important; }
    </style>
  </head>
  <body>${bodyContent}</body>
</html>`;
  iframe.srcdoc = safeHtml;

  // Plain text tab
  document.getElementById('plainTextBox').textContent = email.textBody || '(No plain text body)';

  // Headers tab (real MIME headers if available, plus summary)
  const summary = [
    `Message-ID: ${email.messageId}`,
    `From: ${email.fromName} <${email.fromAddr}>`,
    `To: ${email.toAddr}`,
    `Subject: ${email.subject}`,
    `Date: ${email.date}`,
    `Received-At: ${email.createdAt}`,
    `Size: ${(email.sizeBytes / 1024).toFixed(2)} KB`
  ].join('\n');

  document.getElementById('rawHeadersBox').textContent = email.rawHeaders
    ? `${summary}\n\n--- RAW MIME HEADERS ---\n${email.rawHeaders}`
    : summary;

  // Default to HTML view tab
  switchViewTab('html');

  if (window.lucide) lucide.createIcons();

  // Mobile layout helper
  const detailPanel = document.getElementById('emailDetailPanel');
  if (window.innerWidth <= 768) {
    detailPanel.classList.add('mobile-active');
  }
}

function switchViewTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
  document.querySelectorAll('.view-tab-pane').forEach(pane => pane.classList.remove('active'));

  if (tabName === 'html') {
    document.getElementById('tabHtml').classList.add('active');
    document.getElementById('paneHtml').classList.add('active');
  } else if (tabName === 'text') {
    document.getElementById('tabText').classList.add('active');
    document.getElementById('paneText').classList.add('active');
  } else if (tabName === 'headers') {
    document.getElementById('tabHeaders').classList.add('active');
    document.getElementById('paneHeaders').classList.add('active');
  }
}

function closeDetailViewMobile() {
  document.getElementById('emailDetailPanel').classList.remove('mobile-active');
}

function copyDetectedOtp() {
  if (currentEmailData && currentEmailData.otpCode) {
    navigator.clipboard.writeText(currentEmailData.otpCode).then(() => {
      showToast(`Copied OTP: ${currentEmailData.otpCode}`, 'success');
    });
  }
}

function copyRawMime() {
  const headers = document.getElementById('rawHeadersBox').textContent;
  navigator.clipboard.writeText(headers).then(() => {
    showToast('Headers copied to clipboard', 'info');
  });
}

function downloadRawEml() {
  if (!currentEmailData) return;
  downloadProtectedFile(
    `/api/emails/${currentEmailData.id}/raw`,
    `email-${currentEmailData.id.slice(0, 8)}.eml`
  );
}

async function deleteCurrentEmail() {
  if (!currentEmailData) return;
  if (!confirm('Are you sure you want to delete this email?')) return;

  try {
    const res = await fetch(`/api/emails/${currentEmailData.id}`, {
      method: 'DELETE',
      headers: authHeaders()
    });
    if (res.ok) {
      showToast('Email deleted', 'info');
      document.getElementById('noSelectionState').classList.remove('hidden');
      document.getElementById('detailContentWrap').classList.add('hidden');
      closeDetailViewMobile();
      if (window.refreshEmails) window.refreshEmails();
    }
  } catch (err) {
    showToast('Failed to delete email', 'error');
  }
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
