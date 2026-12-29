import express from 'express';
import { dbAll, dbGet, dbRun, getSetting, setSetting, getAllSettingsMap } from '../db.js';
import { requireAuth, requireRoles } from '../auth.js';
import { buildHindiConfirmation, buildHindiDelayMessage, round2, generateToken } from '../utils.js';

export const opsRouter = express.Router();

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Helper: next booking code & queue order
async function nextBookingMeta() {
  const countRow = await dbGet('SELECT COALESCE(MAX(id), 0) AS max_id, COALESCE(MAX(queue_order), 0) AS max_q FROM bookings');
  const maxId = Number(countRow?.max_id || 0);
  const maxQ = Number(countRow?.max_q || 0);
  const code = `DH-${2001 + maxId}`;
  const trackingToken = `TK-${2001 + maxId}-${generateToken(2).toUpperCase()}`;
  return { code, trackingToken, queueOrder: maxQ + 1 };
}

// Helper: hard lock double-booking check including travel buffer
export async function checkScheduleConflict({ machineId, pairedTractorId, operatorId, startIso, endIso, travelBufferMins = 30, excludeBookingId = null }) {
  if (!startIso || !endIso) return null;
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return { error: 'Scheduled end time must be after start time.' };
  }
  const bufferMs = (Number(travelBufferMins) || 30) * 60 * 1000;

  const activeRows = await dbAll(
    `SELECT b.id, b.booking_code, b.machine_id, b.paired_tractor_id, b.operator_id,
            b.scheduled_start, b.scheduled_end, b.travel_buffer_mins,
            f.name AS farmer_name, v.name AS village_name,
            m.code AS machine_code, u.name AS operator_name
     FROM bookings b
     JOIN farmers f ON f.id = b.farmer_id
     JOIN villages v ON v.id = b.village_id
     LEFT JOIN machines m ON m.id = b.machine_id
     LEFT JOIN users u ON u.id = b.operator_id
     WHERE b.status IN ('confirmed','dispatched','in_progress')
       AND b.scheduled_start IS NOT NULL AND b.scheduled_end IS NOT NULL
       ${excludeBookingId ? 'AND b.id != ?' : ''}`,
    excludeBookingId ? [excludeBookingId] : []
  );

  for (const row of activeRows) {
    const rStart = new Date(row.scheduled_start).getTime();
    const rEnd = new Date(row.scheduled_end).getTime();
    const rBuf = (Number(row.travel_buffer_mins) || 30) * 60 * 1000;
    const overlaps = startMs < rEnd + rBuf && endMs + bufferMs > rStart;
    if (!overlaps) continue;

    if (machineId && (Number(machineId) === Number(row.machine_id) || Number(machineId) === Number(row.paired_tractor_id))) {
      return {
        error: `Double-booking blocked: Machine ${row.machine_code || machineId} is already booked on ${row.booking_code} (${row.farmer_name}, ${row.village_name}) including ${row.travel_buffer_mins}m travel buffer.`,
        conflict: row,
      };
    }
    if (pairedTractorId && (Number(pairedTractorId) === Number(row.machine_id) || Number(pairedTractorId) === Number(row.paired_tractor_id))) {
      return {
        error: `Double-booking blocked: Pulling tractor is busy on ${row.booking_code} (${row.farmer_name}, ${row.village_name}) including travel buffer.`,
        conflict: row,
      };
    }
    if (operatorId && Number(operatorId) === Number(row.operator_id)) {
      return {
        error: `Double-booking blocked: Operator ${row.operator_name || operatorId} is already assigned to ${row.booking_code} (${row.farmer_name}, ${row.village_name}) including travel buffer.`,
        conflict: row,
      };
    }
  }
  return null;
}

// Public Live Queue Tracker (for WhatsApp link shared with farmers)
opsRouter.get('/track/:token', asyncHandler(async (req, res) => {
  const token = req.params.token;
  const booking = await dbGet(
    `SELECT b.id, b.booking_code, b.tracking_token, b.service_category, b.crop, b.status,
            b.requested_date, b.scheduled_start, b.scheduled_end, b.travel_buffer_mins,
            b.queue_order, b.estimated_units, b.unit_label, b.unit_rate, b.estimated_amount,
            b.rain_flagged, b.confirmation_hindi, b.is_group_rate, b.parent_booking_id,
            f.name AS farmer_name, v.name AS village_name, v.name_hi AS village_name_hi,
            fld.name AS field_name, fld.area_acres,
            m.code AS machine_code, m.name AS machine_name, m.status AS machine_status,
            u.name AS operator_name, u.phone AS operator_phone,
            r.label AS service_label, r.label_hi AS service_label_hi
     FROM bookings b
     JOIN farmers f ON f.id = b.farmer_id
     JOIN villages v ON v.id = b.village_id
     LEFT JOIN fields fld ON fld.id = b.field_id
     LEFT JOIN machines m ON m.id = b.machine_id
     LEFT JOIN users u ON u.id = b.operator_id
     LEFT JOIN equipment_rates r ON r.category = b.service_category
     WHERE b.tracking_token = ? OR b.booking_code = ?`,
    [token, token]
  );

  if (!booking) return res.status(404).json({ error: 'Tracking link not found' });

  const aheadRow = await dbGet(
    `SELECT COUNT(*) AS c FROM bookings
     WHERE status IN ('draft','pending','confirmed','dispatched','in_progress')
       AND queue_order < ?
       AND service_category = ?`,
    [booking.queue_order, booking.service_category]
  );
  const aheadCount = Number(aheadRow?.c || 0);

  const updates = await dbAll(
    `SELECT channel, language, message, created_at FROM notifications
     WHERE booking_id = ? ORDER BY id DESC LIMIT 10`,
    [booking.id]
  );

  res.json({ booking, queue_position: aheadCount + 1, jobs_ahead: aheadCount, updates });
}));

// Settings & Rates
opsRouter.get('/settings', requireAuth, asyncHandler(async (_req, res) => {
  res.json({
    settings: await getAllSettingsMap(),
    rates: await dbAll('SELECT * FROM equipment_rates ORDER BY id'),
    villages: await dbAll('SELECT * FROM villages ORDER BY name'),
  });
}));

opsRouter.put('/settings', requireRoles('admin'), asyncHandler(async (req, res) => {
  const updates = req.body?.settings || {};
  for (const [k, v] of Object.entries(updates)) {
    await setSetting(k, v);
  }
  res.json({ settings: await getAllSettingsMap() });
}));

opsRouter.put('/rates/:id', requireRoles('admin'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await dbGet('SELECT * FROM equipment_rates WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Rate not found' });
  const { default_rate, group_discount_pct, deposit_amount, notes } = req.body || {};
  await dbRun(
    `UPDATE equipment_rates
     SET default_rate = ?, group_discount_pct = ?, deposit_amount = ?, notes = ?
     WHERE id = ?`,
    [
      default_rate !== undefined ? Number(default_rate) : existing.default_rate,
      group_discount_pct !== undefined ? Number(group_discount_pct) : existing.group_discount_pct,
      deposit_amount !== undefined ? Number(deposit_amount) : existing.deposit_amount,
      notes !== undefined ? notes : existing.notes,
      id,
    ]
  );
  res.json({ rate: await dbGet('SELECT * FROM equipment_rates WHERE id = ?', [id]) });
}));

// Villages
opsRouter.get('/villages', requireAuth, asyncHandler(async (_req, res) => {
  res.json({ villages: await dbAll('SELECT * FROM villages ORDER BY name') });
}));

opsRouter.post('/villages', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const { name, name_hi, distance_km, travel_minutes_base, sarpanch_name, sarpanch_phone } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Village name is required' });
  const info = await dbRun(
    `INSERT INTO villages (name, name_hi, distance_km, travel_minutes_base, sarpanch_name, sarpanch_phone)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [name, name_hi || name, Number(distance_km) || 12, Number(travel_minutes_base) || 30, sarpanch_name || null, sarpanch_phone || null]
  );
  res.status(201).json({ village: await dbGet('SELECT * FROM villages WHERE id = ?', [info.lastInsertRowid]) });
}));

// Weather-Aware Smart Scheduling
opsRouter.post('/villages/:id/rain-alert', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const villageId = Number(req.params.id);
  const rainAlert = req.body?.rain_alert ? 1 : 0;
  const village = await dbGet('SELECT * FROM villages WHERE id = ?', [villageId]);
  if (!village) return res.status(404).json({ error: 'Village not found' });

  await dbRun('UPDATE villages SET rain_alert = ? WHERE id = ?', [rainAlert, villageId]);
  const flagged = await dbRun(
    `UPDATE bookings
     SET rain_flagged = ?, updated_at = CURRENT_TIMESTAMP
     WHERE village_id = ? AND status IN ('draft','pending','confirmed','dispatched')`,
    [rainAlert, villageId]
  );

  res.json({ village: await dbGet('SELECT * FROM villages WHERE id = ?', [villageId]), affected_bookings: flagged.changes });
}));

opsRouter.post('/bookings/rain-reschedule', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const { village_id, add_days = 2 } = req.body || {};
  const days = Math.max(1, Number(add_days) || 2);
  const affected = await dbAll(
    `SELECT b.*, f.name AS farmer_name, v.name_hi AS village_name_hi, m.code AS machine_code
     FROM bookings b
     JOIN farmers f ON f.id = b.farmer_id
     JOIN villages v ON v.id = b.village_id
     LEFT JOIN machines m ON m.id = b.machine_id
     WHERE b.rain_flagged = 1
       AND b.status IN ('draft','pending','confirmed','dispatched')
       ${village_id ? 'AND b.village_id = ?' : ''}`,
    village_id ? [Number(village_id)] : []
  );

  let count = 0;
  for (const b of affected) {
    const newDate = new Date(b.requested_date || Date.now());
    newDate.setDate(newDate.getDate() + days);
    const newDateStr = newDate.toISOString().slice(0, 10);

    let newStart = b.scheduled_start;
    let newEnd = b.scheduled_end;
    if (newStart && newEnd) {
      const s = new Date(newStart);
      const e = new Date(newEnd);
      s.setDate(s.getDate() + days);
      e.setDate(e.getDate() + days);
      newStart = s.toISOString();
      newEnd = e.toISOString();
    }

    await dbRun(
      `UPDATE bookings
       SET requested_date = ?, scheduled_start = ?, scheduled_end = ?,
           rain_flagged = 0, status = CASE WHEN status IN ('confirmed','dispatched') THEN 'rescheduled' ELSE status END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [newDateStr, newStart, newEnd, b.id]
    );

    const msg = buildHindiDelayMessage({
      farmerName: b.farmer_name,
      bookingCode: b.booking_code,
      machineCode: b.machine_code || 'Assigned soon',
      reasonHi: 'तेज़ बारिश की चेतावनी के कारण खेत में नमी है।',
      newEta: newDateStr,
    });
    await dbRun(
      `INSERT INTO notifications (recipient_type, farmer_id, booking_id, channel, language, message, status)
       VALUES ('farmer', ?, ?, 'whatsapp', 'hi', ?, 'sent')`,
      [b.farmer_id, b.id, msg]
    );
    count++;
  }

  res.json({ rescheduled_count: count, added_days: days });
}));

// Staff & Machines
opsRouter.get('/staff', requireAuth, asyncHandler(async (req, res) => {
  const role = req.query.role;
  const rows = await dbAll(
    `SELECT u.id, u.name, u.phone, u.email, u.role, u.village_id, u.language, u.hourly_wage, u.is_active,
            v.name AS village_name
     FROM users u
     LEFT JOIN villages v ON v.id = u.village_id
     ${role ? 'WHERE u.role = ?' : ''}
     ORDER BY u.role, u.name`,
    role ? [role] : []
  );
  res.json({ staff: rows });
}));

opsRouter.get('/machines', requireAuth, asyncHandler(async (req, res) => {
  const category = req.query.category;
  const raw = await dbAll(
    `SELECT m.*, v.name AS home_village_name
     FROM machines m
     LEFT JOIN villages v ON v.id = m.home_village_id
     ${category ? 'WHERE m.category = ?' : ''}
     ORDER BY m.category, m.code`,
    category ? [category] : []
  );
  const rows = raw.map((m) => ({
    ...m,
    service_overdue: Number(m.engine_hours) >= Number(m.next_service_hours) ? 1 : 0,
    hours_until_service: Math.round((Number(m.next_service_hours) - Number(m.engine_hours)) * 10) / 10,
  }));
  res.json({ machines: rows });
}));

opsRouter.post('/machines', requireRoles('admin'), asyncHandler(async (req, res) => {
  const { code, name, category, model, purchase_price, service_interval_hours = 250, home_village_id, daily_emi_share = 0, hourly_fuel_norm = 4.5, notes } = req.body || {};
  if (!code || !name || !category) return res.status(400).json({ error: 'Code, name, and category are required' });
  const info = await dbRun(
    `INSERT INTO machines (code, name, category, model, status, engine_hours, service_interval_hours, last_service_hours, next_service_hours, purchase_price, daily_emi_share, hourly_fuel_norm, home_village_id, notes)
     VALUES (?, ?, ?, ?, 'available', 0, ?, 0, ?, ?, ?, ?, ?, ?)`,
    [code.trim().toUpperCase(), name.trim(), category, model || '', Number(service_interval_hours), Number(service_interval_hours), Number(purchase_price) || 0, Number(daily_emi_share) || 0, Number(hourly_fuel_norm) || 4.5, home_village_id ? Number(home_village_id) : null, notes || null]
  );
  res.status(201).json({ machine: await dbGet('SELECT * FROM machines WHERE id = ?', [info.lastInsertRowid]) });
}));

opsRouter.patch('/machines/:id', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await dbGet('SELECT * FROM machines WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Machine not found' });
  const { status, engine_hours, next_service_hours, notes } = req.body || {};
  await dbRun(
    'UPDATE machines SET status = ?, engine_hours = ?, next_service_hours = ?, notes = ? WHERE id = ?',
    [
      status || existing.status,
      engine_hours !== undefined ? Number(engine_hours) : existing.engine_hours,
      next_service_hours !== undefined ? Number(next_service_hours) : existing.next_service_hours,
      notes !== undefined ? notes : existing.notes,
      id,
    ]
  );
  res.json({ machine: await dbGet('SELECT * FROM machines WHERE id = ?', [id]) });
}));

// Farmers CRM & Fields
opsRouter.get('/farmers', requireAuth, asyncHandler(async (req, res) => {
  if (req.user.role === 'customer') {
    const f = await dbAll(
      `SELECT f.*, v.name AS village_name, v.name_hi AS village_name_hi
       FROM farmers f JOIN villages v ON v.id = f.village_id
       WHERE f.id = ?`,
      [req.user.farmer_id || -1]
    );
    const fields = req.user.farmer_id
      ? await dbAll('SELECT fld.*, v.name AS village_name FROM fields fld JOIN villages v ON v.id = fld.village_id WHERE fld.farmer_id = ? ORDER BY fld.id DESC', [req.user.farmer_id])
      : [];
    return res.json({ farmers: f.map((x) => ({ ...x, fields })) });
  }
  const q = String(req.query.q || '').trim().toLowerCase();
  const rows = await dbAll(
    `SELECT f.*, v.name AS village_name, v.name_hi AS village_name_hi,
            COALESCE((SELECT SUM(due_amount) FROM invoices i WHERE i.farmer_id = f.id), 0) AS outstanding_due,
            (SELECT COUNT(*) FROM fields fl WHERE fl.farmer_id = f.id) AS field_count,
            (SELECT COUNT(*) FROM bookings b WHERE b.farmer_id = f.id) AS booking_count
     FROM farmers f
     JOIN villages v ON v.id = f.village_id
     ${q ? 'WHERE lower(f.name) LIKE ? OR f.phone LIKE ? OR lower(v.name) LIKE ?' : ''}
     ORDER BY f.name`,
    q ? [`%${q}%`, `%${q}%`, `%${q}%`] : []
  );
  const allFields = await dbAll('SELECT fl.*, v.name AS village_name FROM fields fl JOIN villages v ON v.id = fl.village_id ORDER BY fl.id DESC');
  const fieldsByFarmer = new Map();
  for (const fl of allFields) {
    if (!fieldsByFarmer.has(fl.farmer_id)) fieldsByFarmer.set(fl.farmer_id, []);
    fieldsByFarmer.get(fl.farmer_id).push(fl);
  }
  res.json({ farmers: rows.map((r) => ({ ...r, fields: fieldsByFarmer.get(r.id) || [] })) });
}));

opsRouter.post('/farmers', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const { name, phone, village_id, is_sarpanch_group, group_name, khata_credit_limit = 25000, preferred_lang = 'hi', notes } = req.body || {};
  if (!name || !phone || !village_id) return res.status(400).json({ error: 'Name, phone, and village are required' });
  const info = await dbRun(
    `INSERT INTO farmers (name, phone, village_id, is_sarpanch_group, group_name, khata_credit_limit, preferred_lang, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [name.trim(), String(phone).trim(), Number(village_id), is_sarpanch_group ? 1 : 0, group_name || null, Number(khata_credit_limit) || 25000, preferred_lang, notes || null]
  );
  res.status(201).json({ farmer: await dbGet('SELECT * FROM farmers WHERE id = ?', [info.lastInsertRowid]) });
}));

opsRouter.get('/fields', requireAuth, asyncHandler(async (req, res) => {
  const farmerId = req.user.role === 'customer' ? req.user.farmer_id : (req.query.farmer_id ? Number(req.query.farmer_id) : null);
  const rows = farmerId
    ? await dbAll('SELECT fl.*, v.name AS village_name, v.name_hi AS village_name_hi FROM fields fl JOIN villages v ON v.id = fl.village_id WHERE fl.farmer_id = ? ORDER BY fl.id DESC', [farmerId])
    : await dbAll('SELECT fl.*, v.name AS village_name, f.name AS farmer_name FROM fields fl JOIN villages v ON v.id = fl.village_id JOIN farmers f ON f.id = fl.farmer_id ORDER BY fl.id DESC');
  res.json({ fields: rows });
}));

opsRouter.post('/fields', requireAuth, asyncHandler(async (req, res) => {
  const farmerId = req.user.role === 'customer' ? req.user.farmer_id : Number(req.body?.farmer_id);
  const { name, village_id, input_value, input_unit = 'bigha', soil_type = 'black_cotton', notes } = req.body || {};
  if (!farmerId || !name || !input_value) return res.status(400).json({ error: 'Farmer, field name, and size are required' });
  const factor = Number(await getSetting('bigha_to_acre', '0.625')) || 0.625;
  const val = Number(input_value);
  const areaAcres = input_unit === 'bigha' ? round2(val * factor) : round2(val);
  const fRow = await dbGet('SELECT village_id FROM farmers WHERE id = ?', [farmerId]);
  const vid = Number(village_id) || fRow?.village_id;

  const info = await dbRun(
    `INSERT INTO fields (farmer_id, name, village_id, area_acres, original_input_value, original_input_unit, soil_type, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [farmerId, name.trim(), vid, areaAcres, val, input_unit === 'bigha' ? 'bigha' : 'acre', soil_type, notes || null]
  );
  res.status(201).json({ field: await dbGet('SELECT * FROM fields WHERE id = ?', [info.lastInsertRowid]), bigha_to_acre_factor: factor });
}));

// Bookings list (filtered by role)
opsRouter.get('/bookings', requireAuth, asyncHandler(async (req, res) => {
  const status = req.query.status;
  const source = req.query.source;
  const date = req.query.date;
  const where = [];
  const params = [];

  if (req.user.role === 'customer') {
    where.push('b.farmer_id = ?');
    params.push(req.user.farmer_id || -1);
  } else if (req.user.role === 'operator') {
    where.push('b.operator_id = ?');
    params.push(req.user.id);
  }
  if (status) {
    where.push('b.status = ?');
    params.push(status);
  }
  if (source) {
    where.push('b.source = ?');
    params.push(source);
  }
  if (date) {
    where.push('b.requested_date = ?');
    params.push(date);
  }

  const rows = await dbAll(
    `SELECT b.*,
            f.name AS farmer_name, f.phone AS farmer_phone, f.is_sarpanch_group, f.group_name,
            v.name AS village_name, v.name_hi AS village_name_hi, v.travel_minutes_base, v.rain_alert AS village_rain_alert,
            fl.name AS field_name, fl.area_acres, fl.original_input_value, fl.original_input_unit,
            m.code AS machine_code, m.name AS machine_name, m.status AS machine_status, m.engine_hours AS machine_engine_hours,
            pt.code AS paired_tractor_code,
            u.name AS operator_name, u.phone AS operator_phone,
            r.label AS service_label, r.label_hi AS service_label_hi,
            jl.id AS job_log_id, jl.worked_hours, jl.idle_stuck_hours, jl.actual_area_acres, jl.billable_amount, jl.farmer_signature_url, jl.field_photo_url
     FROM bookings b
     JOIN farmers f ON f.id = b.farmer_id
     JOIN villages v ON v.id = b.village_id
     LEFT JOIN fields fl ON fl.id = b.field_id
     LEFT JOIN machines m ON m.id = b.machine_id
     LEFT JOIN machines pt ON pt.id = b.paired_tractor_id
     LEFT JOIN users u ON u.id = b.operator_id
     LEFT JOIN equipment_rates r ON r.category = b.service_category
     LEFT JOIN job_logs jl ON jl.booking_id = b.id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY
       CASE b.status
         WHEN 'in_progress' THEN 1
         WHEN 'dispatched' THEN 2
         WHEN 'confirmed' THEN 3
         WHEN 'pending' THEN 4
         WHEN 'draft' THEN 5
         WHEN 'rescheduled' THEN 6
         WHEN 'completed' THEN 7
         ELSE 8
       END,
       b.queue_order ASC`,
    params
  );

  res.json({ bookings: rows });
}));

// Create Booking (with auto-bundle Straw Reaper after Combine Harvester!)
opsRouter.post('/bookings', requireAuth, asyncHandler(async (req, res) => {
  const {
    farmer_id,
    field_id,
    village_id,
    service_category,
    crop = 'wheat',
    source = 'phone',
    voice_transcript,
    group_batch_id,
    is_group_rate,
    requested_date,
    scheduled_start,
    scheduled_end,
    machine_id,
    paired_tractor_id,
    operator_id,
    estimated_units,
    family_count,
    notes,
  } = req.body || {};

  const targetFarmerId = req.user.role === 'customer' ? req.user.farmer_id : Number(farmer_id);
  if (!targetFarmerId || !service_category || !requested_date) {
    return res.status(400).json({ error: 'Farmer, service type, and requested date are required' });
  }

  const farmer = await dbGet('SELECT * FROM farmers WHERE id = ?', [targetFarmerId]);
  if (!farmer) return res.status(404).json({ error: 'Farmer not found' });

  const rateRow = await dbGet('SELECT * FROM equipment_rates WHERE category = ?', [service_category]);
  if (!rateRow) return res.status(400).json({ error: 'Invalid service category' });

  const field = field_id ? await dbGet('SELECT * FROM fields WHERE id = ?', [Number(field_id)]) : null;
  const targetVillageId = Number(village_id) || field?.village_id || farmer.village_id;
  const village = await dbGet('SELECT * FROM villages WHERE id = ?', [targetVillageId]);

  const travelBufferMins = village?.travel_minutes_base || 30;
  const effectiveSource = req.user.role === 'customer' ? 'farmer_app' : source;
  const groupApplied = is_group_rate || effectiveSource === 'sarpanch_group' || Boolean(farmer.is_sarpanch_group);
  const unitRate = groupApplied
    ? round2(rateRow.default_rate * (1 - (rateRow.group_discount_pct || 0) / 100))
    : rateRow.default_rate;

  const estUnits = Number(estimated_units) || (rateRow.billing_unit === 'acre' ? (field?.area_acres || 4) : 3);
  const estAmount = round2(estUnits * unitRate);

  if (scheduled_start && scheduled_end && (machine_id || operator_id)) {
    const conflict = await checkScheduleConflict({
      machineId: machine_id ? Number(machine_id) : null,
      pairedTractorId: paired_tractor_id ? Number(paired_tractor_id) : null,
      operatorId: operator_id ? Number(operator_id) : null,
      startIso: scheduled_start,
      endIso: scheduled_end,
      travelBufferMins,
    });
    if (conflict) return res.status(409).json(conflict);
  }

  const initialStatus = effectiveSource === 'whatsapp_voice' && req.user.role !== 'customer'
    ? 'draft'
    : scheduled_start && machine_id && operator_id
      ? 'confirmed'
      : 'pending';

  const { code, trackingToken, queueOrder } = await nextBookingMeta();
  const machineRow = machine_id ? await dbGet('SELECT code FROM machines WHERE id = ?', [Number(machine_id)]) : null;
  const confirmationHindi = buildHindiConfirmation({
    farmerName: farmer.name,
    bookingCode: code,
    serviceLabelHi: rateRow.label_hi,
    dateStr: requested_date,
    villageNameHi: village?.name_hi || village?.name || 'इंदौर',
    areaAcres: field?.area_acres || estUnits,
    machineCode: machineRow?.code,
    trackingUrl: `/track/${trackingToken}`,
  });

  const info = await dbRun(
    `INSERT INTO bookings (
       booking_code, tracking_token, farmer_id, field_id, village_id, service_category, crop, source,
       voice_transcript, group_batch_id, is_group_rate, requested_date, scheduled_start, scheduled_end,
       travel_buffer_mins, queue_order, status, machine_id, paired_tractor_id, operator_id,
       estimated_units, unit_label, unit_rate, estimated_amount, rain_flagged, confirmation_hindi, notes
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      code, trackingToken, targetFarmerId, field?.id || null, targetVillageId, service_category, crop, effectiveSource,
      voice_transcript || null, group_batch_id || (family_count ? `GRP-${Date.now().toString().slice(-4)}` : null),
      groupApplied ? 1 : 0, requested_date, scheduled_start || null, scheduled_end || null,
      travelBufferMins, queueOrder, initialStatus, machine_id ? Number(machine_id) : null,
      paired_tractor_id ? Number(paired_tractor_id) : null, operator_id ? Number(operator_id) : null,
      estUnits, rateRow.billing_unit, unitRate, estAmount, village?.rain_alert ? 1 : 0,
      initialStatus === 'draft' ? null : confirmationHindi,
      family_count ? `${notes ? notes + ' | ' : ''}Sarpanch group: ${family_count} families` : (notes || null),
    ]
  );
  const bookingId = info.lastInsertRowid;

  if (initialStatus !== 'draft') {
    await dbRun(
      `INSERT INTO notifications (recipient_type, farmer_id, booking_id, channel, language, message, status)
       VALUES ('farmer', ?, ?, 'whatsapp', 'hi', ?, 'sent')`,
      [targetFarmerId, bookingId, confirmationHindi]
    );
  }

  let bundledBooking = null;
  if (service_category === 'combine_harvester') {
    const srRate = await dbGet('SELECT * FROM equipment_rates WHERE category = ?', ['straw_reaper']);
    if (srRate) {
      const nextDay = new Date(requested_date);
      nextDay.setDate(nextDay.getDate() + 1);
      const nextDayStr = nextDay.toISOString().slice(0, 10);
      const srUnitRate = groupApplied
        ? round2(srRate.default_rate * (1 - (srRate.group_discount_pct || 0) / 100))
        : srRate.default_rate;
      const srMeta = await nextBookingMeta();
      const srHindi = buildHindiConfirmation({
        farmerName: farmer.name,
        bookingCode: srMeta.code,
        serviceLabelHi: srRate.label_hi,
        dateStr: nextDayStr,
        villageNameHi: village?.name_hi || village?.name || 'इंदौर',
        areaAcres: field?.area_acres || estUnits,
        trackingUrl: `/track/${srMeta.trackingToken}`,
        isBundle: true,
      });

      const srInfo = await dbRun(
        `INSERT INTO bookings (
           booking_code, tracking_token, farmer_id, field_id, village_id, service_category, crop, source,
           is_group_rate, requested_date, travel_buffer_mins, queue_order, status, parent_booking_id,
           estimated_units, unit_label, unit_rate, estimated_amount, rain_flagged, confirmation_hindi, notes
         ) VALUES (?, ?, ?, ?, ?, 'straw_reaper', ?, 'auto_bundle', ?, ?, ?, ?, 'pending', ?, ?, 'acre', ?, ?, ?, ?, ?)`,
        [
          srMeta.code, srMeta.trackingToken, targetFarmerId, field?.id || null, targetVillageId, crop,
          groupApplied ? 1 : 0, nextDayStr, travelBufferMins, srMeta.queueOrder, bookingId,
          estUnits, srUnitRate, round2(estUnits * srUnitRate), village?.rain_alert ? 1 : 0, srHindi,
          `Auto-bundled after Combine Harvester ${code} (prevents stubble-burning fines & loss of Kisan Samman Nidhi)`,
        ]
      );
      bundledBooking = await dbGet('SELECT * FROM bookings WHERE id = ?', [srInfo.lastInsertRowid]);
      await dbRun(
        `INSERT INTO notifications (recipient_type, farmer_id, booking_id, channel, language, message, status)
         VALUES ('farmer', ?, ?, 'whatsapp', 'hi', ?, 'sent')`,
        [targetFarmerId, bundledBooking.id, srHindi]
      );
    }
  }

  res.status(201).json({
    booking: await dbGet('SELECT * FROM bookings WHERE id = ?', [bookingId]),
    bundled_straw_reaper: bundledBooking,
  });
}));

// Dispatch / Update / Approve / Reassign Booking (with hard lock)
opsRouter.patch('/bookings/:id', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await dbGet('SELECT * FROM bookings WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Booking not found' });

  const {
    status, machine_id, paired_tractor_id, operator_id,
    scheduled_start, scheduled_end, requested_date,
    queue_order, queue_override_reason, notes,
  } = req.body || {};

  const nextMachineId = machine_id !== undefined ? (machine_id ? Number(machine_id) : null) : existing.machine_id;
  const nextTractorId = paired_tractor_id !== undefined ? (paired_tractor_id ? Number(paired_tractor_id) : null) : existing.paired_tractor_id;
  const nextOpId = operator_id !== undefined ? (operator_id ? Number(operator_id) : null) : existing.operator_id;
  const nextStart = scheduled_start !== undefined ? scheduled_start : existing.scheduled_start;
  const nextEnd = scheduled_end !== undefined ? scheduled_end : existing.scheduled_end;
  const nextStatus = status || existing.status;

  if (queue_order !== undefined && Number(queue_order) !== Number(existing.queue_order) && !queue_override_reason) {
    return res.status(400).json({ error: 'Fair queue rule: a written reason is required to override queue order.' });
  }

  if (['confirmed', 'dispatched', 'in_progress'].includes(nextStatus) && nextStart && nextEnd) {
    const conflict = await checkScheduleConflict({
      machineId: nextMachineId,
      pairedTractorId: nextTractorId,
      operatorId: nextOpId,
      startIso: nextStart,
      endIso: nextEnd,
      travelBufferMins: existing.travel_buffer_mins,
      excludeBookingId: id,
    });
    if (conflict) return res.status(409).json(conflict);
  }

  const farmer = await dbGet('SELECT name FROM farmers WHERE id = ?', [existing.farmer_id]);
  const village = await dbGet('SELECT name, name_hi FROM villages WHERE id = ?', [existing.village_id]);
  const rateRow = await dbGet('SELECT label_hi FROM equipment_rates WHERE category = ?', [existing.service_category]);
  const machineRow = nextMachineId ? await dbGet('SELECT code FROM machines WHERE id = ?', [nextMachineId]) : null;
  const field = existing.field_id ? await dbGet('SELECT area_acres FROM fields WHERE id = ?', [existing.field_id]) : null;

  let confHi = existing.confirmation_hindi;
  const becameConfirmed = (existing.status === 'draft' || existing.status === 'pending') && ['confirmed', 'dispatched'].includes(nextStatus);
  if (becameConfirmed || !confHi) {
    confHi = buildHindiConfirmation({
      farmerName: farmer?.name || 'Farmer',
      bookingCode: existing.booking_code,
      serviceLabelHi: rateRow?.label_hi || existing.service_category,
      dateStr: requested_date || existing.requested_date,
      villageNameHi: village?.name_hi || village?.name || 'Indore',
      areaAcres: field?.area_acres || existing.estimated_units,
      machineCode: machineRow?.code,
      trackingUrl: `/track/${existing.tracking_token}`,
      isBundle: existing.source === 'auto_bundle',
    });
  }

  await dbRun(
    `UPDATE bookings
     SET status = ?, machine_id = ?, paired_tractor_id = ?, operator_id = ?,
         scheduled_start = ?, scheduled_end = ?, requested_date = ?,
         queue_order = ?, queue_override_reason = ?,
         confirmation_hindi = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      nextStatus, nextMachineId, nextTractorId, nextOpId,
      nextStart || null, nextEnd || null, requested_date || existing.requested_date,
      queue_order !== undefined ? Number(queue_order) : existing.queue_order,
      queue_override_reason || existing.queue_override_reason,
      confHi, notes !== undefined ? notes : existing.notes, id,
    ]
  );

  if (becameConfirmed) {
    await dbRun(
      `INSERT INTO notifications (recipient_type, farmer_id, booking_id, channel, language, message, status)
       VALUES ('farmer', ?, ?, 'whatsapp', 'hi', ?, 'sent')`,
      [existing.farmer_id, id, confHi]
    );
  }

  if (nextStatus === 'dispatched' && nextMachineId) {
    await dbRun("UPDATE machines SET status = 'busy' WHERE id = ? AND status = 'available'", [nextMachineId]);
  }

  res.json({ booking: await dbGet('SELECT * FROM bookings WHERE id = ?', [id]) });
}));

// Notifications feed
opsRouter.get('/notifications', requireAuth, asyncHandler(async (req, res) => {
  if (req.user.role === 'customer') {
    const rows = await dbAll(
      `SELECT n.*, b.booking_code FROM notifications n
       LEFT JOIN bookings b ON b.id = n.booking_id
       WHERE n.farmer_id = ? ORDER BY n.id DESC LIMIT 30`,
      [req.user.farmer_id || -1]
    );
    return res.json({ notifications: rows });
  }
  const rows = await dbAll(
    `SELECT n.*, f.name AS farmer_name, b.booking_code
     FROM notifications n
     LEFT JOIN farmers f ON f.id = n.farmer_id
     LEFT JOIN bookings b ON b.id = n.booking_id
     ORDER BY n.id DESC LIMIT 60`
  );
  res.json({ notifications: rows });
}));

// Machine Availability Calendar
opsRouter.get('/calendar', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const days = Number(req.query.days) || 4;
  const startParam = req.query.start_date || new Date().toISOString().slice(0, 10);
  const machines = await dbAll('SELECT id, code, name, category, status FROM machines ORDER BY category, code');
  const operators = await dbAll("SELECT id, name, phone FROM users WHERE role = 'operator' AND is_active = 1 ORDER BY name");
  const bookings = await dbAll(
    `SELECT b.id, b.booking_code, b.machine_id, b.paired_tractor_id, b.operator_id,
            b.scheduled_start, b.scheduled_end, b.requested_date, b.travel_buffer_mins,
            b.status, b.service_category, b.rain_flagged,
            f.name AS farmer_name, v.name AS village_name,
            u.name AS operator_name
     FROM bookings b
     JOIN farmers f ON f.id = b.farmer_id
     JOIN villages v ON v.id = b.village_id
     LEFT JOIN users u ON u.id = b.operator_id
     WHERE b.status NOT IN ('cancelled')
     ORDER BY b.scheduled_start ASC, b.queue_order ASC`
  );
  res.json({ start_date: startParam, days, machines, operators, bookings });
}));
