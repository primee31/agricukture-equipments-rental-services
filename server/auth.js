import express from 'express';
import { dbAll, dbGet, dbRun } from './db.js';
import { generateToken, hashPassword, verifyPassword } from './utils.js';

export const authRouter = express.Router();

export async function getAuthUser(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (!token) return null;
  const row = await dbGet(
    `SELECT u.id, u.name, u.phone, u.email, u.role, u.village_id, u.language, u.hourly_wage,
            v.name AS village_name, v.name_hi AS village_name_hi,
            f.id AS farmer_id, f.is_sarpanch_group, f.group_name, f.khata_credit_limit
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN villages v ON v.id = u.village_id
     LEFT JOIN farmers f ON f.user_id = u.id
     WHERE s.token = ? AND s.expires_at > CURRENT_TIMESTAMP AND u.is_active = 1`,
    [token]
  );
  return row ? { ...row, token } : null;
}

export function requireAuth(req, res, next) {
  getAuthUser(req)
    .then((user) => {
      if (!user) return res.status(401).json({ error: 'Authentication required' });
      req.user = user;
      next();
    })
    .catch(next);
}

export function requireRoles(...roles) {
  return (req, res, next) => {
    getAuthUser(req)
      .then((user) => {
        if (!user) return res.status(401).json({ error: 'Authentication required' });
        if (!roles.includes(user.role)) {
          return res.status(403).json({ error: 'You do not have permission for this action' });
        }
        req.user = user;
        next();
      })
      .catch(next);
  };
}

async function createSession(userId) {
  const token = generateToken(24);
  const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await dbRun('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', [token, userId, expires]);
  return token;
}

authRouter.post('/login', async (req, res, next) => {
  try {
    const { phone, email, identifier, password } = req.body || {};
    const idVal = String(identifier || phone || email || '').trim();
    if (!idVal || !password) {
      return res.status(400).json({ error: 'Phone/email and password are required' });
    }
    const user = await dbGet(
      'SELECT * FROM users WHERE (phone = ? OR lower(email) = lower(?)) AND is_active = 1',
      [idVal, idVal]
    );
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    const token = await createSession(user.id);
    const full = await dbGet(
      `SELECT u.id, u.name, u.phone, u.email, u.role, u.village_id, u.language, u.hourly_wage,
              v.name AS village_name, v.name_hi AS village_name_hi,
              f.id AS farmer_id, f.is_sarpanch_group, f.group_name, f.khata_credit_limit
       FROM users u
       LEFT JOIN villages v ON v.id = u.village_id
       LEFT JOIN farmers f ON f.user_id = u.id
       WHERE u.id = ?`,
      [user.id]
    );
    res.json({ token, user: full });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/register', async (req, res, next) => {
  try {
    const { name, phone, password, village_id, language = 'hi' } = req.body || {};
    if (!name || !phone || !password || !village_id) {
      return res.status(400).json({ error: 'Name, phone, village, and password are required' });
    }
    const cleanPhone = String(phone).trim();
    const existingUser = await dbGet('SELECT id FROM users WHERE phone = ?', [cleanPhone]);
    if (existingUser) {
      return res.status(409).json({ error: 'An account with this phone already exists' });
    }
    const pwHash = hashPassword(password);
    const userInfo = await dbRun(
      `INSERT INTO users (name, phone, email, password_hash, role, village_id, language)
       VALUES (?, ?, ?, ?, 'customer', ?, ?)`,
      [String(name).trim(), cleanPhone, null, pwHash, Number(village_id), language]
    );
    const userId = userInfo.lastInsertRowid;

    const existingFarmer = await dbGet('SELECT id FROM farmers WHERE phone = ?', [cleanPhone]);
    if (existingFarmer) {
      await dbRun(
        'UPDATE farmers SET user_id = ?, name = ?, village_id = ?, preferred_lang = ? WHERE id = ?',
        [userId, String(name).trim(), Number(village_id), language, existingFarmer.id]
      );
    } else {
      await dbRun(
        'INSERT INTO farmers (user_id, name, phone, village_id, preferred_lang) VALUES (?, ?, ?, ?, ?)',
        [userId, String(name).trim(), cleanPhone, Number(village_id), language]
      );
    }

    const token = await createSession(userId);
    const full = await dbGet(
      `SELECT u.id, u.name, u.phone, u.email, u.role, u.village_id, u.language,
              v.name AS village_name, v.name_hi AS village_name_hi,
              f.id AS farmer_id, f.is_sarpanch_group, f.group_name, f.khata_credit_limit
       FROM users u
       LEFT JOIN villages v ON v.id = u.village_id
       LEFT JOIN farmers f ON f.user_id = u.id
       WHERE u.id = ?`,
      [userId]
    );
    res.status(201).json({ token, user: full });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (token) {
      await dbRun('DELETE FROM sessions WHERE token = ?', [token]);
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.patch('/language', requireAuth, async (req, res, next) => {
  try {
    const lang = req.body?.language === 'hi' ? 'hi' : 'en';
    await dbRun('UPDATE users SET language = ? WHERE id = ?', [lang, req.user.id]);
    if (req.user.farmer_id) {
      await dbRun('UPDATE farmers SET preferred_lang = ? WHERE id = ?', [lang, req.user.farmer_id]);
    }
    res.json({ language: lang });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/public/bootstrap', async (_req, res, next) => {
  try {
    const villages = await dbAll('SELECT id, name, name_hi, distance_km, travel_minutes_base, rain_alert FROM villages ORDER BY name');
    const rates = await dbAll('SELECT * FROM equipment_rates ORDER BY id');
    const settingsRows = await dbAll('SELECT key, value FROM settings');
    const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));
    res.json({ villages, rates, settings });
  } catch (err) {
    next(err);
  }
});
