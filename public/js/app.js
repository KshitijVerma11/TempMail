// ==========================================================================
// TempMail PRO — Core Application Logic
// ==========================================================================

let state = {
  customAlias: 'inbox',
  currentDomain: 'mail.vinxa.in',
  isCatchAll: true,
  currentFilter: 'all',
  searchQuery: '',
  emails: [],
  selectedEmailId: null,
  activeMailboxes: [],
  allowedDomains: ['mail.vinxa.in', 'vinxa.in'],
  soundEnabled: true,
  timerSeconds: 10,
  timerInterval: null
};

// WebSocket instance
let socket = null;
let wsReconnectTimeout = null;
let emptyStateTemplate = null;

// Initialize when DOM loaded
document.addEventListener('DOMContentLoaded', async () => {
  const isAuth = await checkAuthSession();
  if (isAuth) {
    initApp();
  }
});

async function initApp() {
  // Load saved sound preference
  const savedSound = localStorage.getItem('tempmail_sound');
  if (savedSound !== null) {
    state.soundEnabled = savedSound === 'true';
    updateSoundIcon();
  }

  // Load stats and available domains
  await loadStats();

  // Setup domain select
  populateDomainSelect();

  // Generate initial alias if not set
  if (!state.customAlias || state.customAlias === 'inbox') {
    generateRandomAddress(false);
  } else {
    updateAddressUI();
  }

  // Fetch emails
  await refreshEmails();

  // Start 10-second countdown timer
  startCountdownTimer();

  // Connect WebSocket for instant updates
  connectWebSocket();

  // Setup input listeners
  const aliasInput = document.getElementById('customAliasInput');
  aliasInput.addEventListener('input', (e) => {
    state.customAlias = e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '');
    e.target.value = state.customAlias;
    if (state.isCatchAll) {
      setCatchAllMode(false);
    }
    updateAddressUI();
    refreshEmails();
  });

  const domainSelect = document.getElementById('domainSelect');
  domainSelect.addEventListener('change', (e) => {
    state.currentDomain = e.target.value;
    document.getElementById('domainBadge').textContent = state.currentDomain;
    updateAddressUI();
    refreshEmails();
  });
}

function getFullAddress() {
  const alias = state.customAlias.trim() || 'inbox';
  return `${alias}@${state.currentDomain}`;
}

function updateAddressUI() {
  const customAliasInput = document.getElementById('customAliasInput');
  customAliasInput.value = state.customAlias;

  const domainSelect = document.getElementById('domainSelect');
  domainSelect.value = state.currentDomain;

  const titleEl = document.getElementById('currentInboxTitle');
  const subtitleEl = document.getElementById('currentAddressSubtitle');

  if (state.isCatchAll) {
    titleEl.textContent = 'Catch-All Mailbox';
    subtitleEl.textContent = `All messages across ${state.currentDomain}`;
    document.getElementById('catchAllToggleBtn').classList.add('active');
  } else {
    const full = getFullAddress();
    titleEl.textContent = state.customAlias;
    subtitleEl.textContent = full;
    document.getElementById('catchAllToggleBtn').classList.remove('active');
  }
}

function toggleCatchAll() {
  setCatchAllMode(!state.isCatchAll);
  refreshEmails();
}

function setCatchAllMode(active) {
  state.isCatchAll = active;
  updateAddressUI();
}

function generateRandomAddress(autoFetch = true) {
  const words = ['alpha', 'cyber', 'quick', 'secure', 'star', 'nexus', 'pulse', 'spark', 'beta', 'titan'];
  const word = words[Math.floor(Math.random() * words.length)];
  const randNum = Math.floor(1000 + Math.random() * 9000);
  state.customAlias = `${word}-${randNum}`;
  state.isCatchAll = false;
  updateAddressUI();
  if (autoFetch) {
    refreshEmails();
    showToast(`Generated: ${getFullAddress()}`, 'info');
  }
}

function copyCurrentAddress() {
  const addr = getFullAddress();
  navigator.clipboard.writeText(addr).then(() => {
    showToast(`Copied address: ${addr}`, 'success');
  });
}

/* ================= 10-SECOND COUNTDOWN & REFRESH ================= */

function startCountdownTimer() {
  if (state.timerInterval) clearInterval(state.timerInterval);
  state.timerSeconds = 10;
  updateTimerUI();

  state.timerInterval = setInterval(() => {
    state.timerSeconds -= 1;
    if (state.timerSeconds <= 0) {
      state.timerSeconds = 10;
      refreshEmails(true);
    }
    updateTimerUI();
  }, 1000);
}

function updateTimerUI() {
  const countdownEl = document.getElementById('countdownSecs');
  if (countdownEl) countdownEl.textContent = state.timerSeconds;

  const ring = document.getElementById('timerRing');
  if (ring) {
    const circumference = 2 * Math.PI * 14;
    const offset = circumference - (state.timerSeconds / 10) * circumference;
    ring.style.strokeDashoffset = offset;
  }
}

function triggerManualReload() {
  state.timerSeconds = 10;
  updateTimerUI();
  refreshEmails();
  showToast('Mailbox refreshed', 'info');
}

/* ================= FETCH & RENDER EMAILS ================= */

async function refreshEmails(isSilent = false) {
  try {
    const mailboxParam = state.isCatchAll ? 'all' : getFullAddress();
    const query = new URLSearchParams({
      mailbox: mailboxParam,
      limit: 100
    });

    if (state.searchQuery) {
      query.append('search', state.searchQuery);
    }

    const res = await fetch(`/api/emails?${query.toString()}`, {
      headers: authHeaders()
    });

    if (res.status === 401) {
      clearAuthToken();
      showAuthModal();
      return;
    }

    const data = await res.json();
    if (data.success) {
      state.emails = data.emails || [];
      renderEmailList();
      updateFilterCounts();
      loadStats();
    }
  } catch (err) {
    if (!isSilent) console.error('Failed to fetch emails:', err);
  }
}

function renderEmailList() {
  const container = document.getElementById('emailItemsContainer');
  if (!emptyStateTemplate) {
    emptyStateTemplate = document.getElementById('emptyState');
  }
  const emptyState = emptyStateTemplate;

  let filtered = [...state.emails];
  if (state.currentFilter === 'otp') {
    filtered = filtered.filter(e => e.otpCode);
  } else if (state.currentFilter === 'unread') {
    filtered = filtered.filter(e => !e.isRead);
  } else if (state.currentFilter === 'attachments') {
    filtered = filtered.filter(e => e.attachmentsCount > 0);
  }

  if (filtered.length === 0) {
    container.innerHTML = '';
    if (emptyState) {
      container.appendChild(emptyState);
      emptyState.classList.remove('hidden');
    }
    return;
  }

  if (emptyState) {
    emptyState.classList.add('hidden');
  }
  container.innerHTML = '';

  filtered.forEach(email => {
    const card = document.createElement('div');
    card.className = `email-card ${!email.isRead ? 'unread' : ''} ${state.selectedEmailId === email.id ? 'active' : ''}`;
    card.onclick = () => selectEmail(email.id);

    const timeAgo = formatTimeAgo(parseServerDate(email.createdAt || email.date));

    card.innerHTML = `
      <div class="card-top-row">
        <div class="card-sender" title="${escapeHtml(email.fromName || email.fromAddr)}">
          ${escapeHtml(email.fromName || email.fromAddr)}
        </div>
        <div class="card-time">${timeAgo}</div>
      </div>
      <div class="card-subject">${escapeHtml(email.subject || '(No Subject)')}</div>
      <div class="card-bottom-row">
        <div class="card-recipient">${escapeHtml(email.toAddr)}</div>
        ${email.otpCode ? `
          <div class="otp-pill" title="Click to copy OTP">
            <i data-lucide="key"></i>
            <span>${escapeHtml(email.otpCode)}</span>
          </div>
        ` : ''}
        ${email.attachmentsCount > 0 ? `
          <span title="${email.attachmentsCount} attachment(s)" style="color: var(--text-dim); font-size: 0.75rem;">
            <i data-lucide="paperclip" style="width: 12px; height: 12px; vertical-align: middle;"></i> ${email.attachmentsCount}
          </span>
        ` : ''}
      </div>
    `;

    const otpPill = card.querySelector('.otp-pill');
    if (otpPill && email.otpCode) {
      otpPill.addEventListener('click', (ev) => {
        ev.stopPropagation();
        quickCopyOtp(email.otpCode);
      });
    }

    container.appendChild(card);
  });

  if (window.lucide) lucide.createIcons();
}

async function selectEmail(id) {
  state.selectedEmailId = id;
  renderEmailList();

  try {
    const res = await fetch(`/api/emails/${encodeURIComponent(id)}`, {
      headers: authHeaders()
    });

    if (res.status === 401) {
      clearAuthToken();
      showAuthModal();
      return;
    }

    const data = await res.json();
    if (!res.ok || !data.success || !data.email) {
      console.error('[Mail] Failed to load email:', res.status, data);
      showToast(data.error || `Failed to load email (HTTP ${res.status})`, 'error');
      return;
    }

    renderEmailDetail(data.email);
    const item = state.emails.find(e => e.id === id);
    if (item) item.isRead = true;
    updateFilterCounts();
  } catch (err) {
    console.error('[Mail] Error opening email:', err);
    showToast(`Failed to load email details: ${err.message}`, 'error');
  }
}

function quickCopyOtp(code) {
  navigator.clipboard.writeText(code).then(() => {
    showToast(`Copied OTP: ${code}`, 'success');
  });
}

function updateFilterCounts() {
  document.getElementById('countAll').textContent = state.emails.length;
  document.getElementById('countOtp').textContent = state.emails.filter(e => e.otpCode).length;
  document.getElementById('countUnread').textContent = state.emails.filter(e => !e.isRead).length;
  document.getElementById('countAttachments').textContent = state.emails.filter(e => e.attachmentsCount > 0).length;
}

function setFilter(filterType) {
  state.currentFilter = filterType;
  document.querySelectorAll('.filter-pill').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.filter === filterType);
  });
  renderEmailList();
}

function handleSearch(val) {
  state.searchQuery = val.trim();
  refreshEmails();
}

async function clearCurrentMailbox() {
  const mailbox = state.isCatchAll ? 'all' : getFullAddress();
  if (!confirm(`Are you sure you want to clear all emails in ${mailbox}?`)) return;

  try {
    const res = await fetch(`/api/emails?mailbox=${encodeURIComponent(mailbox)}`, {
      method: 'DELETE',
      headers: authHeaders()
    });
    if (res.ok) {
      showToast('Mailbox cleared', 'info');
      state.selectedEmailId = null;
      document.getElementById('noSelectionState').classList.remove('hidden');
      document.getElementById('detailContentWrap').classList.add('hidden');
      refreshEmails();
    }
  } catch (err) {
    showToast('Failed to clear emails', 'error');
  }
}

/* ================= WEBSOCKET REALTIME NOTIFICATIONS ================= */

async function connectWebSocket() {
  if (wsReconnectTimeout) {
    clearTimeout(wsReconnectTimeout);
    wsReconnectTimeout = null;
  }

  const sessionToken = getAuthToken();
  if (!sessionToken) return;

  try {
    // Request short-lived 60s WS token so master JWT is never in URLs
    const res = await fetch('/api/auth/ws-token', { headers: authHeaders() });
    if (!res.ok) {
      if (res.status === 401) {
        clearAuthToken();
        showAuthModal();
      }
      return;
    }
    const data = await res.json();
    if (!data.wsToken) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(data.wsToken)}`;

    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.close();
    }

    socket = new WebSocket(wsUrl);

    socket.onopen = () => {
      console.log('[WS] Connected to live mail stream');
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'NEW_EMAIL') {
          handleIncomingRealtimeEmail(msg.email);
        }
      } catch (e) {}
    };

    socket.onclose = (event) => {
      if (event.code === 4001 || !getAuthToken()) {
        return; // Do not retry on auth rejection or logout
      }
      wsReconnectTimeout = setTimeout(connectWebSocket, 5000);
    };
  } catch (err) {
    wsReconnectTimeout = setTimeout(connectWebSocket, 5000);
  }
}

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      gain.gain.setValueAtTime(0.08, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.25);
    });
  } catch (e) {}
}

function handleIncomingRealtimeEmail(email) {
  if (state.soundEnabled) {
    playNotificationChime();
  }

  const otpMsg = email.otp_code ? ` [OTP: ${email.otp_code}]` : '';
  showToast(`New Mail from ${email.from_name || email.from_addr}${otpMsg}`, 'success');

  triggerManualReload();
}

function toggleSound() {
  state.soundEnabled = !state.soundEnabled;
  localStorage.setItem('tempmail_sound', state.soundEnabled);
  updateSoundIcon();
  showToast(`Sound notifications ${state.soundEnabled ? 'Enabled' : 'Disabled'}`, 'info');
}

function updateSoundIcon() {
  const icon = document.getElementById('soundIcon');
  if (icon) {
    icon.setAttribute('data-lucide', state.soundEnabled ? 'volume-2' : 'volume-x');
    if (window.lucide) lucide.createIcons();
  }
}

/* ================= STATS & SETTINGS MODALS ================= */

async function loadStats() {
  try {
    const res = await fetch('/api/stats', { headers: authHeaders() });
    const data = await res.json();
    if (data.success && data.stats) {
      const { stats } = data;
      state.allowedDomains = stats.allowedDomains || ['mail.vinxa.in', 'vinxa.in'];

      if (!state.allowedDomains.includes(state.currentDomain)) {
        state.currentDomain = stats.defaultDomain || state.allowedDomains[0];
        populateDomainSelect();
        updateAddressUI();
      }

      document.getElementById('smtpSublabel').textContent = `Listening on :${stats.smtpPort}`;
      document.getElementById('statTotalEmails').textContent = stats.totalEmails;
      document.getElementById('statUnreadEmails').textContent = stats.unreadEmails;
      document.getElementById('statActiveBoxes').textContent = (stats.activeMailboxes || []).length;

      const domainsList = document.getElementById('statsDomainsList');
      domainsList.innerHTML = stats.allowedDomains.map(d => `<span class="domain-tag">${escapeHtml(d)}</span>`).join('');

      renderActiveMailboxesSidebar(stats.activeMailboxes || []);
      renderRecentOtpsModal(stats.recentOtps || []);
    }
  } catch (err) {}
}

function populateDomainSelect() {
  const select = document.getElementById('domainSelect');
  select.innerHTML = '';
  state.allowedDomains.forEach(domain => {
    const opt = document.createElement('option');
    opt.value = domain;
    opt.textContent = domain;
    if (domain === state.currentDomain) opt.selected = true;
    select.appendChild(opt);
  });
  document.getElementById('domainBadge').textContent = state.currentDomain;
}

function renderActiveMailboxesSidebar(boxes) {
  const list = document.getElementById('activeMailboxesList');
  list.innerHTML = '';
  if (boxes.length === 0) {
    list.innerHTML = '<div style="font-size: 0.75rem; color: var(--text-dim); padding: 4px;">No active mailboxes yet</div>';
    return;
  }

  boxes.slice(0, 10).forEach(box => {
    const item = document.createElement('div');
    const isCurrent = !state.isCatchAll && getFullAddress().toLowerCase() === box.address.toLowerCase();
    item.className = `mailbox-item ${isCurrent ? 'active' : ''}`;
    item.onclick = () => {
      const [alias, domain] = box.address.split('@');
      if (alias && domain) {
        state.customAlias = alias;
        state.currentDomain = domain;
        state.isCatchAll = false;
        updateAddressUI();
        refreshEmails();
      }
    };
    item.innerHTML = `
      <span class="mailbox-addr" title="${escapeHtml(box.address)}">${escapeHtml(box.address)}</span>
      <span class="mailbox-badge">${box.count}</span>
    `;
    list.appendChild(item);
  });
}

function renderRecentOtpsModal(otps) {
  const list = document.getElementById('recentOtpList');
  list.innerHTML = '';
  if (otps.length === 0) {
    list.innerHTML = '<div style="color: var(--text-dim); font-size: 0.8rem;">No OTPs received yet</div>';
    return;
  }

  otps.forEach(o => {
    const row = document.createElement('div');
    row.className = 'recent-otp-item';
    row.innerHTML = `
      <div>
        <div style="font-weight: 600; color: #fff;">${escapeHtml(o.subject || 'Verification')}</div>
        <div style="font-size: 0.7rem; color: var(--text-dim);">${escapeHtml(o.to_addr)}</div>
      </div>
      <button type="button" class="btn btn-sm btn-accent">
        <i data-lucide="key" style="width: 12px; height: 12px;"></i>
        <span>${escapeHtml(o.otp_code)}</span>
      </button>
    `;
    const btn = row.querySelector('button');
    if (btn) {
      btn.addEventListener('click', () => quickCopyOtp(o.otp_code));
    }
    list.appendChild(row);
  });

  if (window.lucide) lucide.createIcons();
}

function openStatsModal() {
  loadStats();
  document.getElementById('statsModal').classList.remove('hidden');
}

function closeStatsModal() {
  document.getElementById('statsModal').classList.add('hidden');
}

function openSettingsModal() {
  document.getElementById('settingsModal').classList.remove('hidden');
  document.getElementById('currentPass').value = '';
  document.getElementById('newPass').value = '';
  document.getElementById('settingsAlert').classList.add('hidden');
}

function closeSettingsModal() {
  document.getElementById('settingsModal').classList.add('hidden');
}

async function handleChangePassword(e) {
  e.preventDefault();
  const currentPassword = document.getElementById('currentPass').value;
  const newPassword = document.getElementById('newPass').value;
  const alertEl = document.getElementById('settingsAlert');

  try {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ currentPassword, newPassword })
    });
    const data = await res.json();
    if (data.success) {
      alertEl.className = 'alert-box success';
      alertEl.textContent = 'Password updated successfully!';
      alertEl.classList.remove('hidden');
      setTimeout(closeSettingsModal, 1500);
    } else {
      alertEl.className = 'alert-box error';
      alertEl.textContent = data.error || 'Failed to update password';
      alertEl.classList.remove('hidden');
    }
  } catch (err) {
    alertEl.className = 'alert-box error';
    alertEl.textContent = 'Server connection error';
    alertEl.classList.remove('hidden');
  }
}

/* ================= TOAST NOTIFICATION HELPER ================= */

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  let iconName = 'info';
  if (type === 'success') iconName = 'check-circle';
  if (type === 'error') iconName = 'alert-circle';

  toast.innerHTML = `
    <i data-lucide="${iconName}"></i>
    <span>${escapeHtml(message)}</span>
  `;

  container.appendChild(toast);
  if (window.lucide) lucide.createIcons();

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

function parseServerDate(dateStr) {
  if (!dateStr) return new Date();
  // SQLite datetime('now') returns UTC 'YYYY-MM-DD HH:MM:SS' without 'Z'
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateStr)) {
    return new Date(dateStr.replace(' ', 'T') + 'Z');
  }
  return new Date(dateStr);
}

function formatTimeAgo(date) {
  const seconds = Math.floor((new Date() - date) / 1000);
  if (seconds < 10) return 'Just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return date.toLocaleDateString();
}
