import dotenv from 'dotenv';
import pg from 'pg';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = __dirname;
export const DB_PATH = path.join(DATA_DIR, 'dharti.db');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Ensure PostgreSQL NUMERIC (1700) and BIGINT/INT8 (20) return JavaScript numbers
// so sums, counts, and rates behave identically to SQLite.
pg.types.setTypeParser(1700, (val) => (val === null ? null : parseFloat(val)));
pg.types.setTypeParser(20, (val) => (val === null ? null : parseInt(val, 10)));

const DATABASE_URL = (process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || '').trim();
export const isPostgres = /^postgres(ql)?:\/\//i.test(DATABASE_URL);
export const DB_ENGINE = isPostgres ? 'supabase-postgres' : 'sqlite';

let pgPool = null;
let sqliteDb = null;

if (isPostgres) {
  const needsSsl =
    process.env.DATABASE_SSL === 'true' ||
    /supabase\.(co|com)|pooler\.supabase/i.test(DATABASE_URL) ||
    /sslmode=require/i.test(DATABASE_URL);

  pgPool = new pg.Pool({
    connectionString: DATABASE_URL,
    ssl: needsSsl ? { rejectUnauthorized: false } : false,
    max: 12,
    idleTimeoutMillis: 30000,
  });
} else {
  sqliteDb = new DatabaseSync(DB_PATH);
  sqliteDb.exec('PRAGMA foreign_keys = ON;');
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
}

// Convert SQLite `?` positional placeholders to PostgreSQL `$1, $2, ...`
function toPgPlaceholders(sql) {
  let idx = 0;
  let inSingle = false;
  let out = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingle = !inSingle;
      out += ch;
    } else if (ch === '?' && !inSingle) {
      idx += 1;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

// Normalize undefined -> null for pg/sqlite parameter binding
function cleanParams(params = []) {
  return params.map((p) => (p === undefined ? null : p));
}

export async function dbAll(sql, params = []) {
  const args = cleanParams(params);
  if (isPostgres) {
    const res = await pgPool.query(toPgPlaceholders(sql), args);
    return res.rows;
  }
  return sqliteDb.prepare(sql).all(...args);
}

export async function dbGet(sql, params = []) {
  const args = cleanParams(params);
  if (isPostgres) {
    const res = await pgPool.query(toPgPlaceholders(sql), args);
    return res.rows[0] || null;
  }
  return sqliteDb.prepare(sql).get(...args) || null;
}

export async function dbRun(sql, params = []) {
  const args = cleanParams(params);
  if (isPostgres) {
    const trimmed = sql.trim();
    const isInsert = /^INSERT\s+/i.test(trimmed);
    const hasReturning = /\bRETURNING\b/i.test(trimmed);
    const pgSql = toPgPlaceholders(trimmed);
    try {
      const finalSql = isInsert && !hasReturning ? `${pgSql.replace(/;$/, '')} RETURNING id` : pgSql;
      const res = await pgPool.query(finalSql, args);
      return {
        lastInsertRowid: res.rows?.[0]?.id !== undefined ? Number(res.rows[0].id) : null,
        changes: res.rowCount ?? 0,
      };
    } catch (err) {
      // Fallback for tables without an `id` column (e.g. settings, sessions)
      if (isInsert && !hasReturning && /column "id" does not exist/i.test(err.message)) {
        const res = await pgPool.query(pgSql, args);
        return { lastInsertRowid: null, changes: res.rowCount ?? 0 };
      }
      throw err;
    }
  }
  const info = sqliteDb.prepare(sql).run(...args);
  return {
    lastInsertRowid: info.lastInsertRowid !== undefined ? Number(info.lastInsertRowid) : null,
    changes: info.changes ?? 0,
  };
}

export async function dbExec(sql) {
  if (isPostgres) {
    await pgPool.query(sql);
    return;
  }
  sqliteDb.exec(sql);
}

export async function closeDb() {
  if (isPostgres && pgPool) {
    await pgPool.end();
  }
}

export async function initSchema() {
  if (isPostgres) {
    const schemaPath = path.join(__dirname, '..', 'supabase', 'schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    await pgPool.query(schemaSql);
    return;
  }

  // Local SQLite mirror schema (identical columns & constraints to supabase/schema.sql)
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT UNIQUE NOT NULL,
      email TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','manager','operator','customer')),
      village_id INTEGER,
      language TEXT NOT NULL DEFAULT 'en',
      hourly_wage REAL NOT NULL DEFAULT 150,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      label TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS villages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      name_hi TEXT NOT NULL,
      distance_km REAL NOT NULL DEFAULT 10,
      travel_minutes_base INTEGER NOT NULL DEFAULT 25,
      rain_alert INTEGER NOT NULL DEFAULT 0,
      sarpanch_name TEXT,
      sarpanch_phone TEXT
    );

    CREATE TABLE IF NOT EXISTS equipment_rates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      label_hi TEXT NOT NULL,
      default_rate REAL NOT NULL,
      billing_unit TEXT NOT NULL CHECK(billing_unit IN ('hour','acre','day')),
      deposit_amount REAL NOT NULL DEFAULT 0,
      group_discount_pct REAL NOT NULL DEFAULT 10,
      notes TEXT,
      auto_bundle_category TEXT
    );

    CREATE TABLE IF NOT EXISTS machines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('tractor','seed_drill','combine_harvester','straw_reaper')),
      model TEXT,
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','busy','maintenance','breakdown')),
      engine_hours REAL NOT NULL DEFAULT 0,
      service_interval_hours REAL NOT NULL DEFAULT 250,
      last_service_hours REAL NOT NULL DEFAULT 0,
      next_service_hours REAL NOT NULL DEFAULT 250,
      purchase_price REAL NOT NULL DEFAULT 0,
      daily_emi_share REAL NOT NULL DEFAULT 0,
      hourly_fuel_norm REAL NOT NULL DEFAULT 4.5,
      home_village_id INTEGER,
      notes TEXT,
      FOREIGN KEY (home_village_id) REFERENCES villages(id)
    );

    CREATE TABLE IF NOT EXISTS farmers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      village_id INTEGER NOT NULL,
      is_sarpanch_group INTEGER NOT NULL DEFAULT 0,
      group_name TEXT,
      khata_credit_limit REAL NOT NULL DEFAULT 25000,
      preferred_lang TEXT NOT NULL DEFAULT 'hi',
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (village_id) REFERENCES villages(id)
    );

    CREATE TABLE IF NOT EXISTS small_tools (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      qr_token TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('battery_sprayer','water_pump')),
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','checked_out','damaged','maintenance')),
      condition_status TEXT NOT NULL DEFAULT 'good' CHECK(condition_status IN ('good','minor_wear','damaged')),
      daily_rate REAL NOT NULL DEFAULT 300,
      deposit_amount REAL NOT NULL DEFAULT 1000,
      current_farmer_id INTEGER,
      notes TEXT,
      FOREIGN KEY (current_farmer_id) REFERENCES farmers(id)
    );

    CREATE TABLE IF NOT EXISTS fields (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      farmer_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      village_id INTEGER NOT NULL,
      area_acres REAL NOT NULL,
      original_input_value REAL NOT NULL,
      original_input_unit TEXT NOT NULL CHECK(original_input_unit IN ('acre','bigha')),
      soil_type TEXT NOT NULL DEFAULT 'black_cotton',
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (farmer_id) REFERENCES farmers(id) ON DELETE CASCADE,
      FOREIGN KEY (village_id) REFERENCES villages(id)
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_code TEXT NOT NULL UNIQUE,
      tracking_token TEXT NOT NULL UNIQUE,
      farmer_id INTEGER NOT NULL,
      field_id INTEGER,
      village_id INTEGER NOT NULL,
      service_category TEXT NOT NULL CHECK(service_category IN ('tractor_rotavator','seed_drill','combine_harvester','straw_reaper')),
      crop TEXT NOT NULL DEFAULT 'wheat',
      source TEXT NOT NULL DEFAULT 'phone' CHECK(source IN ('phone','missed_call','whatsapp_voice','sarpanch_group','farmer_app','auto_bundle')),
      voice_transcript TEXT,
      group_batch_id TEXT,
      is_group_rate INTEGER NOT NULL DEFAULT 0,
      requested_date TEXT NOT NULL,
      scheduled_start TEXT,
      scheduled_end TEXT,
      travel_buffer_mins INTEGER NOT NULL DEFAULT 30,
      queue_order INTEGER NOT NULL,
      queue_override_reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('draft','pending','confirmed','dispatched','in_progress','completed','rescheduled','cancelled')),
      machine_id INTEGER,
      paired_tractor_id INTEGER,
      operator_id INTEGER,
      parent_booking_id INTEGER,
      estimated_units REAL NOT NULL DEFAULT 1,
      unit_label TEXT NOT NULL CHECK(unit_label IN ('hour','acre')),
      unit_rate REAL NOT NULL,
      estimated_amount REAL NOT NULL,
      rain_flagged INTEGER NOT NULL DEFAULT 0,
      confirmation_hindi TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (farmer_id) REFERENCES farmers(id),
      FOREIGN KEY (field_id) REFERENCES fields(id),
      FOREIGN KEY (village_id) REFERENCES villages(id),
      FOREIGN KEY (machine_id) REFERENCES machines(id),
      FOREIGN KEY (paired_tractor_id) REFERENCES machines(id),
      FOREIGN KEY (operator_id) REFERENCES users(id),
      FOREIGN KEY (parent_booking_id) REFERENCES bookings(id)
    );

    CREATE TABLE IF NOT EXISTS job_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL UNIQUE,
      machine_id INTEGER NOT NULL,
      operator_id INTEGER NOT NULL,
      start_hour_meter REAL NOT NULL,
      end_hour_meter REAL NOT NULL,
      worked_hours REAL NOT NULL,
      idle_stuck_hours REAL NOT NULL DEFAULT 0,
      idle_reason TEXT,
      actual_area_acres REAL NOT NULL DEFAULT 0,
      billable_units REAL NOT NULL,
      billable_amount REAL NOT NULL,
      field_photo_url TEXT,
      farmer_signature_url TEXT,
      farmer_signed_name TEXT,
      offline_synced INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (booking_id) REFERENCES bookings(id),
      FOREIGN KEY (machine_id) REFERENCES machines(id),
      FOREIGN KEY (operator_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS fuel_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      booking_id INTEGER,
      operator_id INTEGER NOT NULL,
      liters REAL NOT NULL,
      cost_per_liter REAL NOT NULL DEFAULT 94,
      total_cost REAL NOT NULL,
      meter_reading REAL,
      filled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      notes TEXT,
      FOREIGN KEY (machine_id) REFERENCES machines(id),
      FOREIGN KEY (booking_id) REFERENCES bookings(id),
      FOREIGN KEY (operator_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS tool_rentals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rental_code TEXT NOT NULL UNIQUE,
      tool_id INTEGER NOT NULL,
      farmer_id INTEGER NOT NULL,
      checkout_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      returned_date TEXT,
      daily_rate REAL NOT NULL DEFAULT 300,
      deposit_collected REAL NOT NULL DEFAULT 1000,
      checkout_condition TEXT NOT NULL DEFAULT 'good',
      checkout_photo_url TEXT,
      return_condition TEXT,
      return_photo_url TEXT,
      days_late INTEGER NOT NULL DEFAULT 0,
      late_fee REAL NOT NULL DEFAULT 0,
      damage_fee REAL NOT NULL DEFAULT 0,
      damage_notes TEXT,
      deposit_refunded REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','overdue','returned')),
      handled_by_user_id INTEGER,
      notes TEXT,
      FOREIGN KEY (tool_id) REFERENCES small_tools(id),
      FOREIGN KEY (farmer_id) REFERENCES farmers(id),
      FOREIGN KEY (handled_by_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT NOT NULL UNIQUE,
      farmer_id INTEGER NOT NULL,
      village_id INTEGER NOT NULL,
      season_label TEXT NOT NULL DEFAULT 'Rabi 2026 (Wheat)',
      subtotal REAL NOT NULL DEFAULT 0,
      gst_rate REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      due_amount REAL NOT NULL DEFAULT 0,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'unpaid' CHECK(status IN ('unpaid','partial','paid')),
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (farmer_id) REFERENCES farmers(id),
      FOREIGN KEY (village_id) REFERENCES villages(id)
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      booking_id INTEGER,
      tool_rental_id INTEGER,
      description TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      rate REAL NOT NULL,
      amount REAL NOT NULL,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
      FOREIGN KEY (booking_id) REFERENCES bookings(id),
      FOREIGN KEY (tool_rental_id) REFERENCES tool_rentals(id)
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      farmer_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('cash','upi','khata_adjustment')),
      reference_no TEXT,
      paid_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      recorded_by_user_id INTEGER,
      notes TEXT,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
      FOREIGN KEY (farmer_id) REFERENCES farmers(id),
      FOREIGN KEY (recorded_by_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS spare_parts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0,
      min_threshold INTEGER NOT NULL DEFAULT 2,
      unit_cost REAL NOT NULL DEFAULT 0,
      last_restocked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS maintenance_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('preventive','breakdown','repair')),
      severity TEXT NOT NULL DEFAULT 'medium' CHECK(severity IN ('low','medium','high','critical')),
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','resolved')),
      engine_hours_at_event REAL NOT NULL DEFAULT 0,
      description TEXT NOT NULL,
      reported_by_user_id INTEGER,
      parts_cost REAL NOT NULL DEFAULT 0,
      labor_cost REAL NOT NULL DEFAULT 0,
      spare_part_id INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      resolved_at TEXT,
      FOREIGN KEY (machine_id) REFERENCES machines(id),
      FOREIGN KEY (reported_by_user_id) REFERENCES users(id),
      FOREIGN KEY (spare_part_id) REFERENCES spare_parts(id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_type TEXT NOT NULL,
      farmer_id INTEGER,
      booking_id INTEGER,
      channel TEXT NOT NULL DEFAULT 'whatsapp' CHECK(channel IN ('whatsapp','sms','system')),
      language TEXT NOT NULL DEFAULT 'hi',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sent',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (farmer_id) REFERENCES farmers(id),
      FOREIGN KEY (booking_id) REFERENCES bookings(id)
    );

    CREATE TABLE IF NOT EXISTS operator_payroll (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operator_id INTEGER NOT NULL,
      period_label TEXT NOT NULL,
      logged_hours REAL NOT NULL DEFAULT 0,
      jobs_completed INTEGER NOT NULL DEFAULT 0,
      hourly_rate REAL NOT NULL DEFAULT 150,
      bonus REAL NOT NULL DEFAULT 0,
      gross_pay REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid')),
      paid_at TEXT,
      FOREIGN KEY (operator_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS machine_emis (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      lender TEXT NOT NULL,
      emi_amount REAL NOT NULL,
      due_date TEXT NOT NULL,
      month_label TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid')),
      paid_at TEXT,
      FOREIGN KEY (machine_id) REFERENCES machines(id)
    );

    CREATE TABLE IF NOT EXISTS subsidy_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      scheme_name TEXT NOT NULL,
      claim_pct REAL NOT NULL DEFAULT 40,
      machine_cost REAL NOT NULL,
      claim_amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','verified','approved','disbursed')),
      application_no TEXT,
      expected_date TEXT,
      notes TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (machine_id) REFERENCES machines(id)
    );
  `);
}

export async function getSetting(key, fallback = '') {
  const row = await dbGet('SELECT value FROM settings WHERE key = ?', [key]);
  return row ? row.value : fallback;
}

export async function setSetting(key, value, label = null) {
  await dbRun(
    `INSERT INTO settings (key, value, label, updated_at)
     VALUES (?, ?, COALESCE(?, ?), CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       label = COALESCE(excluded.label, settings.label),
       updated_at = CURRENT_TIMESTAMP`,
    [key, String(value), label, key]
  );
}

export async function getAllSettingsMap() {
  const rows = await dbAll('SELECT key, value FROM settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function recomputeInvoiceTotals(invoiceId) {
  const sumItems = await dbGet('SELECT COALESCE(SUM(amount), 0) AS total FROM invoice_items WHERE invoice_id = ?', [invoiceId]);
  const sumPaid = await dbGet('SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE invoice_id = ?', [invoiceId]);
  const subtotal = Math.round((Number(sumItems?.total) || 0) * 100) / 100;
  const totalAmount = subtotal; // 0% GST agricultural machinery hire exemption
  const paidAmount = Math.round((Number(sumPaid?.paid) || 0) * 100) / 100;
  const dueAmount = Math.max(0, Math.round((totalAmount - paidAmount) * 100) / 100);
  const status = dueAmount <= 0 && totalAmount > 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';
  await dbRun(
    `UPDATE invoices
     SET subtotal = ?, gst_rate = 0, total_amount = ?, paid_amount = ?, due_amount = ?, status = ?
     WHERE id = ?`,
    [subtotal, totalAmount, paidAmount, dueAmount, status, invoiceId]
  );
  return dbGet('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
}
