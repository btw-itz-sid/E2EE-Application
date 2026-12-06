const TOKEN_KEY = 'cipherchat_token';
const USER_KEY = 'cipherchat_user';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function apiRequest(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  register: (payload) =>
    apiRequest('/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  getLoginParams: (username) =>
    apiRequest('/auth/login-params', { method: 'POST', body: JSON.stringify({ username }) }),
  login: (payload) =>
    apiRequest('/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  me: () => apiRequest('/auth/me'),
  updateProfile: (payload) =>
    apiRequest('/auth/profile', { method: 'PATCH', body: JSON.stringify(payload) }),
  listUsers: () => apiRequest('/users'),
  getUser: (id) => apiRequest(`/users/${encodeURIComponent(id)}`),
  getMessages: (peerId, limit = 200) =>
    apiRequest(`/messages/${encodeURIComponent(peerId)}?limit=${limit}`),
  markRead: (peerId) =>
    apiRequest(`/messages/${encodeURIComponent(peerId)}/read`, { method: 'POST' }),
  deleteMessage: (messageId) =>
    apiRequest(`/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' }),
};
