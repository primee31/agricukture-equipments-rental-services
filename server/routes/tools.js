import express from 'express';
import { dbAll, dbGet, dbRun, UPLOADS_DIR, getSetting, recomputeInvoiceTotals } from '../db.js';
import { requireAuth, requireRoles } from '../auth.js';
import { saveDataUrlImage, round2 } from '../utils.js';

export const toolsRouter = express.Router();

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Refresh overdue statuses dynamically based on today's date
async function syncOverdueTools() {
  const today = new Date().toISOString().slice(0, 10);
  const lateRate = Number(await getSetting('late_fee_per_day', '300')) || 300;
  const active = await dbAll("SELECT id, due_date FROM tool_rentals WHERE status IN ('active','overdue')");
  for (const r of active) {
    const diffMs = new Date(today).getTime() - new Date(r.due_date).getTime();
    const daysLate = Math.max(0, Math.floor(diffMs / 86400000));
    if (daysLate > 0) {
      await dbRun(
        "UPDATE tool_rentals SET status = 'overdue', days_late = ?, late_fee = ? WHERE id = ?",
        [daysLate, round2(daysLate * lateRate), r.id]
      );
    }
  }
}

// List all small tools & active rentals
toolsRouter.get('/tools', requireAuth, asyncHandler(async (req, res) => {
  await syncOverdueTools();
  const tools = await dbAll(
    `SELECT t.*,
            f.name AS holder_name, f.phone AS holder_phone,
            v.name AS holder_village,
            tr.id AS active_rental_id, tr.rental_code, tr.checkout_date, tr.due_date,
            tr.status AS rental_status, tr.days_late, tr.late_fee, tr.deposit_collected
     FROM small_tools t
     LEFT JOIN farmers f ON f.id = t.current_farmer_id
     LEFT JOIN villages v ON v.id = f.village_id
     LEFT JOIN tool_rentals tr ON tr.tool_id = t.id AND tr.status IN ('active','overdue')
     ORDER BY t.type, t.code`
  );

  let rentals;
  if (req.user.role === 'customer') {
    rentals = await dbAll(
      `SELECT tr.*, t.code AS tool_code, t.name AS tool_name, t.type AS tool_type, t.qr_token,
              f.name AS farmer_name, f.phone AS farmer_phone, v.name AS village_name
       FROM tool_rentals tr
       JOIN small_tools t ON t.id = tr.tool_id
       JOIN farmers f ON f.id = tr.farmer_id
       JOIN villages v ON v.id = f.village_id
       WHERE tr.farmer_id = ?
       ORDER BY tr.id DESC`,
      [req.user.farmer_id || -1]
    );
  } else {
    rentals = await dbAll(
      `SELECT tr.*, t.code AS tool_code, t.name AS tool_name, t.type AS tool_type, t.qr_token,
              f.name AS farmer_name, f.phone AS farmer_phone, v.name AS village_name
       FROM tool_rentals tr
       JOIN small_tools t ON t.id = tr.tool_id
       JOIN farmers f ON f.id = tr.farmer_id
       JOIN villages v ON v.id = f.village_id
       ORDER BY
         CASE tr.status WHEN 'overdue' THEN 1 WHEN 'active' THEN 2 ELSE 3 END,
         tr.id DESC`
    );
  }

  res.json({ tools, rentals });
}));

// Add new small tool
toolsRouter.post('/tools', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const { code, name, type, daily_rate = 300, deposit_amount = 1000, notes } = req.body || {};
  if (!code || !name || !type) return res.status(400).json({ error: 'Code, name, and type are required' });
  const upperCode = code.trim().toUpperCase();
  const qrToken = `QR-DH-${upperCode.replace(/[^A-Z0-9]/g, '')}`;
  const info = await dbRun(
    `INSERT INTO small_tools (code, qr_token, name, type, status, condition_status, daily_rate, deposit_amount, notes)
     VALUES (?, ?, ?, ?, 'available', 'good', ?, ?, ?)`,
    [upperCode, qrToken, name.trim(), type, Number(daily_rate), Number(deposit_amount), notes || 'Waterproof QR sticker attached']
  );
  res.status(201).json({ tool: await dbGet('SELECT * FROM small_tools WHERE id = ?', [info.lastInsertRowid]) });
}));

// QR Lookup
toolsRouter.get('/tools/qr/:token', requireRoles('admin', 'manager', 'operator'), asyncHandler(async (req, res) => {
  await syncOverdueTools();
  const q = req.params.token.trim().toUpperCase();
  const tool = await dbGet(
    `SELECT t.*, f.name AS holder_name, tr.id AS active_rental_id, tr.rental_code,
            tr.checkout_date, tr.due_date, tr.days_late, tr.late_fee, tr.deposit_collected, tr.status AS rental_status
     FROM small_tools t
     LEFT JOIN farmers f ON f.id = t.current_farmer_id
     LEFT JOIN tool_rentals tr ON tr.tool_id = t.id AND tr.status IN ('active','overdue')
     WHERE upper(t.qr_token) = ? OR upper(t.code) = ?`,
    [q, q]
  );
  if (!tool) return res.status(404).json({ error: 'No small tool found for that QR code / ID' });
  res.json({ tool });
}));

// Check-out a small tool (collects ₹1,000 security deposit + condition photo)
toolsRouter.post('/tools/:id/checkout', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const toolId = Number(req.params.id);
  const { farmer_id, due_date, checkout_condition = 'good', checkout_photo_data_url, deposit_collected, notes } = req.body || {};
  const tool = await dbGet('SELECT * FROM small_tools WHERE id = ?', [toolId]);
  if (!tool) return res.status(404).json({ error: 'Tool not found' });
  if (tool.status !== 'available') {
    return res.status(409).json({ error: `Tool ${tool.code} is currently ${tool.status} and cannot be checked out.` });
  }
  if (!farmer_id) return res.status(400).json({ error: 'Farmer is required for check-out' });

  const today = new Date().toISOString().slice(0, 10);
  const defaultDue = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const photoUrl = await saveDataUrlImage(checkout_photo_data_url, UPLOADS_DIR, `tool-out-${tool.code}`);
  const count = Number((await dbGet('SELECT COALESCE(MAX(id), 0) AS c FROM tool_rentals'))?.c || 0);
  const rentalCode = `TRN-${1001 + count}`;
  const deposit = deposit_collected !== undefined ? Number(deposit_collected) : (tool.deposit_amount || 1000);

  const info = await dbRun(
    `INSERT INTO tool_rentals (
       rental_code, tool_id, farmer_id, checkout_date, due_date, daily_rate,
       deposit_collected, checkout_condition, checkout_photo_url, status, handled_by_user_id, notes
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    [rentalCode, toolId, Number(farmer_id), today, due_date || defaultDue, tool.daily_rate, deposit, checkout_condition, photoUrl, req.user.id, notes || null]
  );

  await dbRun(
    "UPDATE small_tools SET status = 'checked_out', current_farmer_id = ?, condition_status = ? WHERE id = ?",
    [Number(farmer_id), checkout_condition, toolId]
  );

  res.status(201).json({
    rental: await dbGet('SELECT * FROM tool_rentals WHERE id = ?', [info.lastInsertRowid]),
    tool: await dbGet('SELECT * FROM small_tools WHERE id = ?', [toolId]),
  });
}));

// Check-in / Return — AUTOMATED ₹1,000 DEPOSIT DEDUCTION & REFUND CALCULATION
toolsRouter.post('/tools/rentals/:rentalId/checkin', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  await syncOverdueTools();
  const rentalId = Number(req.params.rentalId);
  const rental = await dbGet('SELECT * FROM tool_rentals WHERE id = ?', [rentalId]);
  if (!rental) return res.status(404).json({ error: 'Rental not found' });
  if (rental.status === 'returned') return res.status(400).json({ error: 'This tool has already been returned.' });

  const {
    returned_date,
    return_condition = 'good',
    damage_fee = 0,
    damage_notes = '',
    return_photo_data_url,
    add_balance_to_invoice = true,
  } = req.body || {};

  const tool = await dbGet('SELECT * FROM small_tools WHERE id = ?', [rental.tool_id]);
  const farmer = await dbGet('SELECT * FROM farmers WHERE id = ?', [rental.farmer_id]);
  const retDate = returned_date || new Date().toISOString().slice(0, 10);
  const lateRate = Number(await getSetting('late_fee_per_day', '300')) || 300;

  const diffDays = Math.floor((new Date(retDate).getTime() - new Date(rental.due_date).getTime()) / 86400000);
  const daysLate = Math.max(0, diffDays);
  const lateFee = round2(daysLate * lateRate);
  const dmgFee = Math.max(0, round2(Number(damage_fee) || 0));
  const totalDeductions = round2(lateFee + dmgFee);
  const depositRefunded = Math.max(0, round2(Number(rental.deposit_collected) - totalDeductions));
  const extraBalanceOwed = Math.max(0, round2(totalDeductions - Number(rental.deposit_collected)));

  const bookedDays = Math.max(1, Math.ceil((new Date(rental.due_date).getTime() - new Date(rental.checkout_date).getTime()) / 86400000));
  const baseRentAmount = round2(bookedDays * Number(rental.daily_rate));

  const photoUrl = await saveDataUrlImage(return_photo_data_url, UPLOADS_DIR, `tool-in-${tool?.code || rentalId}`);

  await dbRun(
    `UPDATE tool_rentals
     SET returned_date = ?, return_condition = ?, return_photo_url = ?,
         days_late = ?, late_fee = ?, damage_fee = ?, damage_notes = ?,
         deposit_refunded = ?, status = 'returned', handled_by_user_id = ?
     WHERE id = ?`,
    [retDate, return_condition, photoUrl, daysLate, lateFee, dmgFee, damage_notes || null, depositRefunded, req.user.id, rentalId]
  );

  const nextToolStatus = return_condition === 'damaged' ? 'damaged' : 'available';
  await dbRun(
    'UPDATE small_tools SET status = ?, condition_status = ?, current_farmer_id = NULL, notes = ? WHERE id = ?',
    [nextToolStatus, return_condition, damage_notes || tool?.notes || null, rental.tool_id]
  );

  let invoice = null;
  if (add_balance_to_invoice && (baseRentAmount > 0 || extraBalanceOwed > 0)) {
    invoice = await dbGet("SELECT * FROM invoices WHERE farmer_id = ? AND status != 'paid' ORDER BY id DESC LIMIT 1", [rental.farmer_id]);
    if (!invoice) {
      const invCount = Number((await dbGet('SELECT COALESCE(MAX(id), 0) AS c FROM invoices'))?.c || 0);
      const invNo = `INV-2026-${String(101 + invCount).padStart(3, '0')}`;
      const dueDate = await getSetting('rabi_mandi_due', '2027-04-15');
      const inf = await dbRun(
        `INSERT INTO invoices (invoice_no, farmer_id, village_id, season_label, subtotal, gst_rate, total_amount, paid_amount, due_amount, due_date, status, notes)
         VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, ?, 'unpaid', 'Consolidated 0% GST invoice including small tool rental')`,
        [invNo, rental.farmer_id, farmer.village_id, await getSetting('season_name', 'Rabi 2026 (Wheat)'), dueDate]
      );
      invoice = await dbGet('SELECT * FROM invoices WHERE id = ?', [inf.lastInsertRowid]);
    }

    await dbRun(
      `INSERT INTO invoice_items (invoice_id, tool_rental_id, description, quantity, unit, rate, amount)
       VALUES (?, ?, ?, ?, 'day', ?, ?)`,
      [invoice.id, rentalId, `${tool?.name || 'Small Tool'} (${rental.rental_code}) base hire`, bookedDays, rental.daily_rate, baseRentAmount]
    );

    if (extraBalanceOwed > 0) {
      await dbRun(
        `INSERT INTO invoice_items (invoice_id, tool_rental_id, description, quantity, unit, rate, amount)
         VALUES (?, ?, ?, 1, 'flat', ?, ?)`,
        [invoice.id, rentalId, `${tool?.code} late (${daysLate}d)/damage exceeding ₹${rental.deposit_collected} deposit`, extraBalanceOwed, extraBalanceOwed]
      );
    }

    invoice = await recomputeInvoiceTotals(invoice.id);
  }

  res.json({
    summary: {
      rental_code: rental.rental_code,
      booked_days: bookedDays,
      base_rent_amount: baseRentAmount,
      deposit_collected: rental.deposit_collected,
      days_late: daysLate,
      late_fee: lateFee,
      damage_fee: dmgFee,
      total_deductions: totalDeductions,
      deposit_refunded: depositRefunded,
      extra_balance_owed: extraBalanceOwed,
    },
    rental: await dbGet('SELECT * FROM tool_rentals WHERE id = ?', [rentalId]),
    invoice,
  });
}));

// Farmer portal: request a small tool rental
toolsRouter.post('/tools/request', requireRoles('customer'), asyncHandler(async (req, res) => {
  const { tool_id, due_date, notes } = req.body || {};
  const tool = await dbGet('SELECT * FROM small_tools WHERE id = ?', [Number(tool_id)]);
  if (!tool) return res.status(404).json({ error: 'Tool not found' });
  await dbRun(
    `INSERT INTO notifications (recipient_type, farmer_id, channel, language, message, status)
     VALUES ('staff', ?, 'system', 'en', ?, 'sent')`,
    [req.user.farmer_id, `Small tool request: ${req.user.name} requested ${tool.name} (${tool.code}) until ${due_date || '2 days'}. ${notes || ''}`]
  );
  res.status(201).json({ ok: true, message: 'Tool request sent to store manager for pickup & ₹1,000 deposit check-out.' });
}));
