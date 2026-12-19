// ==========================================================================
// Authentication & Session Management
// ==========================================================================

const TOKEN_KEY = 'tempmail_auth_token';

function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function setAuthToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

function clearAuthToken() {
  localStorage.removeItem(TOKEN_KEY);
}

function authHeaders() {
  const token = getAuthToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
  };
}

async function checkAuthSession() {
  const token = getAuthToken();
  if (!token) {
    showAuthModal();
    return false;
  }

  try {
    const res = await fetch('/api/auth/verify', {
      headers: authHeaders()
    });
    if (res.ok) {
      hideAuthModal();
      return true;
    } else {
      clearAuthToken();
      showAuthModal();
      return false;
    }
  } catch (err) {
    console.error('Session check failed:', err);
    showAuthModal();
    return false;
  }
}

function showAuthModal() {
  document.getElementById('authModal').classList.remove('hidden');
  document.getElementById('appContainer').classList.add('hidden');
  document.getElementById('masterPassword').focus();
}

function hideAuthModal() {
  document.getElementById('authModal').classList.add('hidden');
  document.getElementById('appContainer').classList.remove('hidden');
}

async function handleLogin(e) {
  e.preventDefault();
  const password = document.getElementById('masterPassword').value.trim();
  const errorEl = document.getElementById('authError');
  const loginBtn = document.getElementById('loginBtn');

  if (!password) return;

  errorEl.classList.add('hidden');
  loginBtn.disabled = true;
  loginBtn.innerHTML = '<span>Verifying...</span>';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });

    const data = await res.json();
    if (data.success && data.token) {
      setAuthToken(data.token);
      hideAuthModal();
      // Initialize main app
      if (window.initApp) {
        window.initApp();
      }
    } else {
      errorEl.textContent = data.error || 'Invalid password. Please try again.';
      errorEl.classList.remove('hidden');
    }
  } catch (err) {
    errorEl.textContent = 'Server connection error. Please ensure server is running.';
    errorEl.classList.remove('hidden');
  } finally {
    loginBtn.disabled = false;
    loginBtn.innerHTML = '<span>Unlock Mailbox</span> <i data-lucide="arrow-right"></i>';
    if (window.lucide) lucide.createIcons();
  }
}

function logout() {
  clearAuthToken();
  window.location.reload();
}

function togglePasswordVisibility(inputId) {
  const input = document.getElementById(inputId);
  if (input) {
    input.type = input.type === 'password' ? 'text' : 'password';
  }
}
