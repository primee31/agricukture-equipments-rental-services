import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

let supabaseClient = null;
function getSupabaseStorageClient() {
  if (supabaseClient) return supabaseClient;
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
  if (!url || !key) return null;
  supabaseClient = createClient(url, key, { auth: { persistSession: false } });
  return supabaseClient;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, key] = storedHash.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function generateToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateCode(prefix, num) {
  return `${prefix}-${String(num).padStart(4, '0')}`;
}

// Saves base64 data URL image to Supabase Storage when configured,
// otherwise saves locally to server/uploads/.
export async function saveDataUrlImage(dataUrl, uploadsDir, prefix = 'img') {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  if (dataUrl.startsWith('/uploads/') || dataUrl.startsWith('http://') || dataUrl.startsWith('https://')) {
    return dataUrl;
  }
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
  if (!match) return null;
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const contentType = `image/${ext === 'jpg' ? 'jpeg' : ext}`;
  const buffer = Buffer.from(match[2], 'base64');
  const filename = `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;

  const client = getSupabaseStorageClient();
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || 'dharti-uploads').trim();
  if (client) {
    try {
      const { error } = await client.storage.from(bucket).upload(filename, buffer, {
        contentType,
        upsert: false,
      });
      if (!error) {
        const { data } = client.storage.from(bucket).getPublicUrl(filename);
        if (data?.publicUrl) return data.publicUrl;
      }
    } catch {
      // Fallback smoothly to local disk if bucket isn't provisioned yet
    }
  }

  fs.mkdirSync(uploadsDir, { recursive: true });
  const fullPath = path.join(uploadsDir, filename);
  fs.writeFileSync(fullPath, buffer);
  return `/uploads/${filename}`;
}

export function buildHindiConfirmation({
  farmerName,
  bookingCode,
  serviceLabelHi,
  dateStr,
  villageNameHi,
  areaAcres,
  machineCode,
  trackingUrl,
  isBundle = false,
}) {
  const prefix = isBundle ? '🌾 धरती एग्री रेंटल्स (ऑटो बंडल - पराली बचाव)' : '🌾 धरती एग्री रेंटल्स — बुकिंग कन्फर्म';
  const lines = [
    prefix,
    `नमस्ते ${farmerName} जी,`,
    `बुकिंग कोड: ${bookingCode}`,
    `मशीन/सेवा: ${serviceLabelHi}${machineCode ? ` (${machineCode})` : ''}`,
    `तारीख: ${dateStr}`,
    `गाँव/खेत: ${villageNameHi} (${Number(areaAcres || 0).toFixed(2)} एकड़)`,
  ];
  if (trackingUrl) {
    lines.push(`लाइव कतार देखें: ${trackingUrl}`);
  }
  lines.push('कृषि किराया 0% GST मुक्त है। धन्यवाद!');
  return lines.join('\n');
}

export function buildHindiDelayMessage({ farmerName, bookingCode, machineCode, reasonHi, newEta }) {
  return [
    '⚠️ धरती एग्री रेंटल्स — समय अपडेट',
    `नमस्ते ${farmerName} जी, आपकी बुकिंग ${bookingCode} (${machineCode}) में देरी है।`,
    `कारण: ${reasonHi}`,
    newEta ? `नया अनुमानित समय: ${newEta}` : 'हम जल्द नया समय साझा करेंगे।',
    'असुविधा के लिए खेद है।',
  ].join('\n');
}

export function buildHindiDueReminder({ farmerName, invoiceNo, dueAmount, dueDate }) {
  return [
    '📒 धरती एग्री रेंटल्स — खाता अनुस्मारक',
    `नमस्ते ${farmerName} जी,`,
    `बिल नं.: ${invoiceNo} (0% GST)`,
    `बकाया राशि: ₹${Math.round(dueAmount).toLocaleString('en-IN')}`,
    `मंडी देय तिथि: ${dueDate}`,
    'नकद या UPI द्वारा भुगतान करें। धन्यवाद!',
  ].join('\n');
}

export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function safeDateIso(dateInput) {
  const d = new Date(dateInput);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export function formatShortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export function csvEscape(v) {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
