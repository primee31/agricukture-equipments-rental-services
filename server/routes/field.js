import express from 'express';
import { dbAll, dbGet, dbRun, UPLOADS_DIR, getSetting, recomputeInvoiceTotals } from '../db.js';
import { requireAuth, requireRoles } from '../auth.js';
import { saveDataUrlImage, round2, buildHindiDelayMessage } from '../utils.js';

export const fieldRouter = express.Router();

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Operator: Get my active/queued/completed jobs
fieldRouter.get('/operator/jobs', requireRoles('operator', 'admin', 'manager'), asyncHandler(async (req, res) => {
  const opId = req.user.role === 'operator' ? req.user.id : (Number(req.query.operator_id) || req.user.id);
  const rows = await dbAll(
    `SELECT b.*,
            f.name AS farmer_name, f.phone AS farmer_phone,
            v.name AS village_name, v.name_hi AS village_name_hi, v.travel_minutes_base,
            fl.name AS field_name, fl.area_acres, fl.original_input_value, fl.original_input_unit, fl.soil_type,
            m.code AS machine_code, m.name AS machine_name, m.engine_hours AS machine_engine_hours, m.status AS machine_status,
            pt.code AS paired_tractor_code,
            r.label AS service_label, r.label_hi AS service_label_hi,
            jl.id AS job_log_id, jl.start_hour_meter, jl.end_hour_meter, jl.worked_hours, jl.idle_stuck_hours,
            jl.idle_reason, jl.actual_area_acres, jl.billable_units, jl.billable_amount,
            jl.field_photo_url, jl.farmer_signature_url, jl.farmer_signed_name, jl.completed_at
     FROM bookings b
     JOIN farmers f ON f.id = b.farmer_id
     JOIN villages v ON v.id = b.village_id
     LEFT JOIN fields fl ON fl.id = b.field_id
     LEFT JOIN machines m ON m.id = b.machine_id
     LEFT JOIN machines pt ON pt.id = b.paired_tractor_id
     LEFT JOIN equipment_rates r ON r.category = b.service_category
     LEFT JOIN job_logs jl ON jl.booking_id = b.id
     WHERE b.operator_id = ?
       AND b.status IN ('confirmed','dispatched','in_progress','completed')
     ORDER BY
       CASE b.status WHEN 'in_progress' THEN 1 WHEN 'dispatched' THEN 2 WHEN 'confirmed' THEN 3 ELSE 4 END,
       b.queue_order ASC`,
    [opId]
  );

  const myStats = await dbGet(
    `SELECT COALESCE(SUM(worked_hours), 0) AS total_hours,
            COUNT(*) AS completed_jobs,
            COALESCE(SUM(idle_stuck_hours), 0) AS total_idle_hours
     FROM job_logs WHERE operator_id = ?`,
    [opId]
  );

  const myPayroll = await dbAll(
    'SELECT * FROM operator_payroll WHERE operator_id = ? ORDER BY id DESC LIMIT 6',
    [opId]
  );

  res.json({ jobs: rows, stats: myStats, payroll: myPayroll });
}));

// Start a job (marks in_progress)
fieldRouter.post('/operator/jobs/:bookingId/start', requireRoles('operator', 'admin', 'manager'), asyncHandler(async (req, res) => {
  const bookingId = Number(req.params.bookingId);
  const booking = await dbGet('SELECT * FROM bookings WHERE id = ?', [bookingId]);
  if (!booking) return res.status(404).json({ error: 'Booking not found' });
  await dbRun("UPDATE bookings SET status = 'in_progress', updated_at = CURRENT_TIMESTAMP WHERE id = ?", [bookingId]);
  if (booking.machine_id) {
    await dbRun("UPDATE machines SET status = 'busy' WHERE id = ?", [booking.machine_id]);
  }
  res.json({ ok: true, booking: await dbGet('SELECT * FROM bookings WHERE id = ?', [bookingId]) });
}));

async function completeJobInternal({ bookingId, operatorId, payload, offlineSynced = false }) {
  const booking = await dbGet('SELECT * FROM bookings WHERE id = ?', [bookingId]);
  if (!booking) throw new Error('Booking not found');
  const existingLog = await dbGet('SELECT id FROM job_logs WHERE booking_id = ?', [bookingId]);
  if (existingLog) {
    return { alreadyCompleted: true, job_log: await dbGet('SELECT * FROM job_logs WHERE id = ?', [existingLog.id]) };
  }

  const startMeter = Number(payload.start_hour_meter);
  const endMeter = Number(payload.end_hour_meter);
  if (Number.isNaN(startMeter) || Number.isNaN(endMeter) || endMeter < startMeter) {
    throw new Error('End engine hour meter must be greater than or equal to start meter.');
  }

  const idleHours = Math.max(0, Number(payload.idle_stuck_hours) || 0);
  const rawHours = round2(endMeter - startMeter);
  const workedHours = Math.max(0, round2(rawHours - idleHours));
  const actualArea = round2(Number(payload.actual_area_acres) || booking.estimated_units || 0);

  const billableUnits = booking.unit_label === 'hour' ? workedHours : actualArea;
  const billableAmount = round2(billableUnits * booking.unit_rate);

  const fieldPhotoUrl = await saveDataUrlImage(payload.field_photo_data_url, UPLOADS_DIR, `field-${booking.booking_code}`);
  const signatureUrl = await saveDataUrlImage(payload.farmer_signature_data_url, UPLOADS_DIR, `sign-${booking.booking_code}`);

  const machineId = booking.machine_id || Number(payload.machine_id);
  const logInfo = await dbRun(
    `INSERT INTO job_logs (
       booking_id, machine_id, operator_id, start_hour_meter, end_hour_meter,
       worked_hours, idle_stuck_hours, idle_reason, actual_area_acres,
       billable_units, billable_amount, field_photo_url, farmer_signature_url,
       farmer_signed_name, offline_synced, notes
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      bookingId, machineId, operatorId || booking.operator_id, startMeter, endMeter,
      workedHours, idleHours, payload.idle_reason || null, actualArea,
      billableUnits, billableAmount, fieldPhotoUrl, signatureUrl,
      payload.farmer_signed_name || 'Farmer confirmed', offlineSynced ? 1 : 0, payload.notes || null,
    ]
  );

  await dbRun("UPDATE bookings SET status = 'completed', updated_at = CURRENT_TIMESTAMP WHERE id = ?", [bookingId]);

  let preventiveTriggered = false;
  if (machineId) {
    const machine = await dbGet('SELECT * FROM machines WHERE id = ?', [machineId]);
    if (machine) {
      const nextHours = Math.max(Number(machine.engine_hours), endMeter);
      const isDue = nextHours >= Number(machine.next_service_hours);
      await dbRun(
        'UPDATE machines SET engine_hours = ?, status = ? WHERE id = ?',
        [nextHours, isDue ? 'maintenance' : 'available', machineId]
      );

      if (isDue) {
        const existingOpen = await dbGet(
          `SELECT id FROM maintenance_logs WHERE machine_id = ? AND type = 'preventive' AND status IN ('open','in_progress')`,
          [machineId]
        );
        if (!existingOpen) {
          await dbRun(
            `INSERT INTO maintenance_logs (machine_id, type, severity, status, engine_hours_at_event, description, reported_by_user_id)
             VALUES (?, 'preventive', 'high', 'open', ?, ?, ?)`,
            [machineId, nextHours, `Auto-triggered preventive maintenance: ${nextHours} hrs reached service interval (${machine.next_service_hours} hrs).`, operatorId]
          );
          preventiveTriggered = true;
        }
      }
    }
  }

  const season = await getSetting('season_name', 'Rabi 2026 (Wheat)');
  const dueDate = booking.crop === 'soybean'
    ? await getSetting('kharif_mandi_due', '2026-10-31')
    : await getSetting('rabi_mandi_due', '2027-04-15');

  let invoice = await dbGet(
    "SELECT * FROM invoices WHERE farmer_id = ? AND status != 'paid' ORDER BY id DESC LIMIT 1",
    [booking.farmer_id]
  );

  if (!invoice) {
    const invCount = Number((await dbGet('SELECT COALESCE(MAX(id), 0) AS c FROM invoices'))?.c || 0);
    const invNo = `INV-2026-${String(101 + invCount).padStart(3, '0')}`;
    const invInfo = await dbRun(
      `INSERT INTO invoices (invoice_no, farmer_id, village_id, season_label, subtotal, gst_rate, total_amount, paid_amount, due_amount, due_date, status, notes)
       VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, ?, 'unpaid', 'Consolidated 0% GST agricultural hire bill — payable after mandi sale')`,
      [invNo, booking.farmer_id, booking.village_id, season, dueDate]
    );
    invoice = await dbGet('SELECT * FROM invoices WHERE id = ?', [invInfo.lastInsertRowid]);
  }

  const rate = await dbGet('SELECT label FROM equipment_rates WHERE category = ?', [booking.service_category]);
  const idleNote = idleHours > 0 ? ` (${idleHours} hr idle/stuck excluded)` : '';
  await dbRun(
    `INSERT INTO invoice_items (invoice_id, booking_id, description, quantity, unit, rate, amount)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      invoice.id, bookingId,
      `${rate?.label || booking.service_category} — ${booking.booking_code}${idleNote}`,
      billableUnits, booking.unit_label, booking.unit_rate, billableAmount,
    ]
  );

  const updatedInvoice = await recomputeInvoiceTotals(invoice.id);

  return {
    job_log: await dbGet('SELECT * FROM job_logs WHERE id = ?', [logInfo.lastInsertRowid]),
    invoice: updatedInvoice,
    preventive_maintenance_triggered: preventiveTriggered,
  };
}

fieldRouter.post('/operator/jobs/:bookingId/complete', requireRoles('operator', 'admin', 'manager'), async (req, res) => {
  try {
    const result = await completeJobInternal({
      bookingId: Number(req.params.bookingId),
      operatorId: req.user.id,
      payload: req.body || {},
      offlineSynced: Boolean(req.body?.offline_synced),
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Offline PWA Batch Sync endpoint
fieldRouter.post('/operator/sync', requireRoles('operator', 'admin', 'manager'), asyncHandler(async (req, res) => {
  const { items = [] } = req.body || {};
  const results = [];
  for (const item of items) {
    try {
      if (item.type === 'complete_job') {
        const out = await completeJobInternal({
          bookingId: Number(item.booking_id),
          operatorId: req.user.id,
          payload: item.payload || {},
          offlineSynced: true,
        });
        results.push({ client_id: item.client_id, ok: true, result: out });
      } else if (item.type === 'fuel_log') {
        const p = item.payload || {};
        const liters = Number(p.liters) || 0;
        const cpl = Number(p.cost_per_liter) || 94;
        const info = await dbRun(
          `INSERT INTO fuel_logs (machine_id, booking_id, operator_id, liters, cost_per_liter, total_cost, meter_reading, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [Number(p.machine_id), p.booking_id ? Number(p.booking_id) : null, req.user.id, liters, cpl, round2(liters * cpl), p.meter_reading ? Number(p.meter_reading) : null, p.notes || 'Synced from offline mode']
        );
        results.push({ client_id: item.client_id, ok: true, fuel_log_id: info.lastInsertRowid });
      }
    } catch (err) {
      results.push({ client_id: item.client_id, ok: false, error: err.message });
    }
  }
  res.json({ synced: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results });
}));

// Fuel Ledger
fieldRouter.get('/fuel-logs', requireAuth, asyncHandler(async (req, res) => {
  const isOp = req.user.role === 'operator';
  const rows = await dbAll(
    `SELECT fl.*, m.code AS machine_code, m.name AS machine_name, m.hourly_fuel_norm,
            u.name AS operator_name, b.booking_code
     FROM fuel_logs fl
     JOIN machines m ON m.id = fl.machine_id
     JOIN users u ON u.id = fl.operator_id
     LEFT JOIN bookings b ON b.id = fl.booking_id
     ${isOp ? 'WHERE fl.operator_id = ?' : ''}
     ORDER BY fl.id DESC LIMIT 100`,
    isOp ? [req.user.id] : []
  );
  res.json({ fuel_logs: rows });
}));

fieldRouter.post('/fuel-logs', requireRoles('operator', 'manager', 'admin'), asyncHandler(async (req, res) => {
  const { machine_id, booking_id, liters, cost_per_liter = 94, meter_reading, notes } = req.body || {};
  if (!machine_id || !liters || Number(liters) <= 0) {
    return res.status(400).json({ error: 'Machine and diesel liters are required' });
  }
  const totalCost = round2(Number(liters) * Number(cost_per_liter));
  const info = await dbRun(
    `INSERT INTO fuel_logs (machine_id, booking_id, operator_id, liters, cost_per_liter, total_cost, meter_reading, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [Number(machine_id), booking_id ? Number(booking_id) : null, req.user.id, Number(liters), Number(cost_per_liter), totalCost, meter_reading ? Number(meter_reading) : null, notes || null]
  );
  res.status(201).json({ fuel_log: await dbGet('SELECT * FROM fuel_logs WHERE id = ?', [info.lastInsertRowid]) });
}));

// One-Tap Breakdown Alert to Mechanic + Auto-notify Waiting Farmers in Queue
fieldRouter.post('/operator/breakdown', requireRoles('operator', 'manager', 'admin'), asyncHandler(async (req, res) => {
  const { machine_id, description, severity = 'critical' } = req.body || {};
  if (!machine_id || !description) {
    return res.status(400).json({ error: 'Machine and breakdown description are required' });
  }
  const machine = await dbGet('SELECT * FROM machines WHERE id = ?', [Number(machine_id)]);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });

  await dbRun("UPDATE machines SET status = 'breakdown' WHERE id = ?", [machine.id]);
  const maintInfo = await dbRun(
    `INSERT INTO maintenance_logs (machine_id, type, severity, status, engine_hours_at_event, description, reported_by_user_id)
     VALUES (?, 'breakdown', ?, 'open', ?, ?, ?)`,
    [machine.id, severity, machine.engine_hours, description, req.user.id]
  );

  await dbRun(
    `INSERT INTO notifications (recipient_type, channel, language, message, status)
     VALUES ('mechanic', 'system', 'en', ?, 'sent')`,
    [`BREAKDOWN ALERT: ${machine.code} (${machine.name}) at ${machine.engine_hours} engine hrs — ${description}`]
  );

  const waitingBookings = await dbAll(
    `SELECT b.id, b.booking_code, b.farmer_id, f.name AS farmer_name
     FROM bookings b
     JOIN farmers f ON f.id = b.farmer_id
     WHERE b.machine_id = ? AND b.status IN ('confirmed','dispatched','in_progress')`,
    [machine.id]
  );

  for (const wb of waitingBookings) {
    await dbRun(
      `INSERT INTO notifications (recipient_type, farmer_id, booking_id, channel, language, message, status)
       VALUES ('farmer', ?, ?, 'whatsapp', 'hi', ?, 'sent')`,
      [
        wb.farmer_id, wb.id,
        buildHindiDelayMessage({
          farmerName: wb.farmer_name,
          bookingCode: wb.booking_code,
          machineCode: machine.code,
          reasonHi: `मशीन में तकनीकी खराबी (${description}) — मैकेनिक को सूचित कर दिया गया है।`,
          newEta: 'जल्द अपडेट किया जाएगा',
        }),
      ]
    );
  }

  res.status(201).json({
    maintenance_log: await dbGet('SELECT * FROM maintenance_logs WHERE id = ?', [maintInfo.lastInsertRowid]),
    waiting_farmers_notified: waitingBookings.length,
  });
}));
