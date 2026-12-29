const TOKEN_KEY = 'dharti_auth_token';
const OFFLINE_QUEUE_KEY = 'dharti_operator_offline_queue';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch(path, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, {
    ...options,
    headers,
    body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body,
  });

  if (res.headers.get('content-type')?.includes('text/csv')) {
    if (!res.ok) throw new Error('Download failed');
    return res.text();
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export function inr(amount) {
  const n = Math.round(Number(amount) || 0);
  return `₹${n.toLocaleString('en-IN')}`;
}

export function fmtDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function fmtDateTime(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Offline-first PWA queue for Operator field logs
export function getOfflineQueue() {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
}

export function pushOfflineQueue(item) {
  const q = getOfflineQueue();
  const next = [...q, { ...item, client_id: `off-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, queued_at: new Date().toISOString() }];
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
  return next;
}

export function clearOfflineQueue() {
  localStorage.setItem(OFFLINE_QUEUE_KEY, '[]');
}

export function setOfflineQueue(items) {
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
}

export const SERVICE_LABELS = {
  tractor_rotavator: { en: 'Tractor + Rotavator', hi: 'ट्रैक्टर + रोटावेटर', unit: 'hour', rate: 1000 },
  seed_drill: { en: 'Seed Drill', hi: 'सीड ड्रिल', unit: 'acre', rate: 900 },
  combine_harvester: { en: 'Combine Harvester', hi: 'कम्बाइन हार्वेस्टर', unit: 'acre', rate: 2000 },
  straw_reaper: { en: 'Straw Reaper', hi: 'स्ट्रॉ रीपर (भूसा मशीन)', unit: 'acre', rate: 800 },
};

export const SOURCE_LABELS = {
  phone: 'Phone Call',
  missed_call: 'Missed Call',
  whatsapp_voice: 'WhatsApp Voice',
  sarpanch_group: 'Sarpanch Group',
  farmer_app: 'Farmer App',
  auto_bundle: 'Auto-Bundle',
};
