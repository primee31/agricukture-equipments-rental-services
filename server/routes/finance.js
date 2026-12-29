import express from 'express';
import { dbAll, dbGet, dbRun, getSetting, recomputeInvoiceTotals } from '../db.js';
import { requireAuth, requireRoles } from '../auth.js';
import { round2, buildHindiDueReminder, csvEscape, hashPassword } from '../utils.js';

export const financeRouter = express.Router();

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Consolidated 0% GST Invoices
financeRouter.get('/invoices', requireAuth, asyncHandler(async (req, res) => {
  const isCustomer = req.user.role === 'customer';
  const statusFilter = req.query.status;
  const where = [];
  const params = [];
  if (isCustomer) {
    where.push('i.farmer_id = ?');
    params.push(req.user.farmer_id || -1);
  }
  if (statusFilter) {
    where.push('i.status = ?');
    params.push(statusFilter);
  }

  const rows = await dbAll(
    `SELECT i.*, f.name AS farmer_name, f.phone AS farmer_phone, f.group_name,
            v.name AS village_name, v.name_hi AS village_name_hi
     FROM invoices i
     JOIN farmers f ON f.id = i.farmer_id
     JOIN villages v ON v.id = i.village_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY
       CASE i.status WHEN 'unpaid' THEN 1 WHEN 'partial' THEN 2 ELSE 3 END,
       i.id DESC`,
    params
  );

  const allItems = await dbAll('SELECT * FROM invoice_items ORDER BY id');
  const allPays = await dbAll('SELECT * FROM payments ORDER BY id DESC');

  const itemsByInv = new Map();
  for (const it of allItems) {
    if (!itemsByInv.has(it.invoice_id)) itemsByInv.set(it.invoice_id, []);
    itemsByInv.get(it.invoice_id).push(it);
  }
  const paysByInv = new Map();
  for (const p of allPays) {
    if (!paysByInv.has(p.invoice_id)) paysByInv.set(p.invoice_id, []);
    paysByInv.get(p.invoice_id).push(p);
  }

  res.json({
    invoices: rows.map((inv) => ({
      ...inv,
      items: itemsByInv.get(inv.id) || [],
      payments: paysByInv.get(inv.id) || [],
    })),
  });
}));

// Record Cash / UPI / Khata payment
financeRouter.post('/invoices/:id/payments', requireAuth, asyncHandler(async (req, res) => {
  const invoiceId = Number(req.params.id);
  const inv = await dbGet('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
  if (!inv) return res.status(404).json({ error: 'Invoice not found' });

  if (req.user.role === 'customer' && Number(inv.farmer_id) !== Number(req.user.farmer_id)) {
    return res.status(403).json({ error: 'Not allowed to pay another farmer invoice' });
  }

  const { amount, mode = 'upi', reference_no, notes } = req.body || {};
  const payAmt = round2(Number(amount));
  if (!payAmt || payAmt <= 0) return res.status(400).json({ error: 'Payment amount must be greater than zero' });

  await dbRun(
    `INSERT INTO payments (invoice_id, farmer_id, amount, mode, reference_no, recorded_by_user_id, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [invoiceId, inv.farmer_id, payAmt, mode, reference_no || `${mode.toUpperCase()}-${Date.now().toString().slice(-6)}`, req.user.id, notes || null]
  );

  const updated = await recomputeInvoiceTotals(invoiceId);
  res.status(201).json({ invoice: updated });
}));

// Send Hindi Khata due reminder via WhatsApp/SMS
financeRouter.post('/invoices/:id/remind', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const inv = await dbGet(
    `SELECT i.*, f.name AS farmer_name FROM invoices i
     JOIN farmers f ON f.id = i.farmer_id WHERE i.id = ?`,
    [Number(req.params.id)]
  );
  if (!inv) return res.status(404).json({ error: 'Invoice not found' });

  const msg = buildHindiDueReminder({
    farmerName: inv.farmer_name,
    invoiceNo: inv.invoice_no,
    dueAmount: inv.due_amount,
    dueDate: inv.due_date,
  });
  await dbRun(
    `INSERT INTO notifications (recipient_type, farmer_id, channel, language, message, status)
     VALUES ('farmer', ?, 'whatsapp', 'hi', ?, 'sent')`,
    [inv.farmer_id, msg]
  );
  res.json({ ok: true, message: msg });
}));

// Spare Parts & Maintenance
financeRouter.get('/maintenance', requireRoles('admin', 'manager', 'operator'), asyncHandler(async (_req, res) => {
  const logs = await dbAll(
    `SELECT ml.*, m.code AS machine_code, m.name AS machine_name, m.category, m.status AS machine_status,
            u.name AS reported_by_name, sp.name AS spare_part_name
     FROM maintenance_logs ml
     JOIN machines m ON m.id = ml.machine_id
     LEFT JOIN users u ON u.id = ml.reported_by_user_id
     LEFT JOIN spare_parts sp ON sp.id = ml.spare_part_id
     ORDER BY CASE ml.status WHEN 'open' THEN 1 WHEN 'in_progress' THEN 2 ELSE 3 END, ml.id DESC`
  );

  const spares = await dbAll(
    `SELECT *, CASE WHEN quantity <= min_threshold THEN 1 ELSE 0 END AS low_stock
     FROM spare_parts ORDER BY low_stock DESC, name`
  );

  const overdueMachines = await dbAll(
    'SELECT * FROM machines WHERE engine_hours >= next_service_hours - 25 ORDER BY (engine_hours - next_service_hours) DESC'
  );

  res.json({ maintenance_logs: logs, spare_parts: spares, due_machines: overdueMachines });
}));

financeRouter.post('/spare-parts', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const { sku, name, category = 'General', quantity = 0, min_threshold = 2, unit_cost = 0 } = req.body || {};
  if (!sku || !name) return res.status(400).json({ error: 'SKU and part name required' });
  const info = await dbRun(
    `INSERT INTO spare_parts (sku, name, category, quantity, min_threshold, unit_cost, last_restocked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [sku.trim().toUpperCase(), name.trim(), category, Number(quantity), Number(min_threshold), Number(unit_cost), new Date().toISOString().slice(0, 10)]
  );
  res.status(201).json({ part: await dbGet('SELECT * FROM spare_parts WHERE id = ?', [info.lastInsertRowid]) });
}));

financeRouter.patch('/spare-parts/:id', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await dbGet('SELECT * FROM spare_parts WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Spare part not found' });
  const { quantity, min_threshold, unit_cost } = req.body || {};
  await dbRun(
    'UPDATE spare_parts SET quantity = ?, min_threshold = ?, unit_cost = ?, last_restocked_at = ? WHERE id = ?',
    [
      quantity !== undefined ? Number(quantity) : existing.quantity,
      min_threshold !== undefined ? Number(min_threshold) : existing.min_threshold,
      unit_cost !== undefined ? Number(unit_cost) : existing.unit_cost,
      new Date().toISOString().slice(0, 10),
      id,
    ]
  );
  res.json({ part: await dbGet('SELECT * FROM spare_parts WHERE id = ?', [id]) });
}));

financeRouter.patch('/maintenance/:id', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const ml = await dbGet('SELECT * FROM maintenance_logs WHERE id = ?', [id]);
  if (!ml) return res.status(404).json({ error: 'Maintenance record not found' });
  const { status, parts_cost, labor_cost, description } = req.body || {};
  const nextStatus = status || ml.status;
  const resolvedAt = nextStatus === 'resolved' ? new Date().toISOString() : ml.resolved_at;
  await dbRun(
    `UPDATE maintenance_logs
     SET status = ?, parts_cost = ?, labor_cost = ?, description = ?, resolved_at = ?
     WHERE id = ?`,
    [
      nextStatus,
      parts_cost !== undefined ? Number(parts_cost) : ml.parts_cost,
      labor_cost !== undefined ? Number(labor_cost) : ml.labor_cost,
      description || ml.description,
      resolvedAt,
      id,
    ]
  );

  if (nextStatus === 'resolved') {
    const machine = await dbGet('SELECT * FROM machines WHERE id = ?', [ml.machine_id]);
    if (machine) {
      const nextSvc = ml.type === 'preventive' ? Number(machine.engine_hours) + Number(machine.service_interval_hours) : machine.next_service_hours;
      const lastSvc = ml.type === 'preventive' ? machine.engine_hours : machine.last_service_hours;
      await dbRun(
        "UPDATE machines SET status = 'available', last_service_hours = ?, next_service_hours = ? WHERE id = ?",
        [lastSvc, nextSvc, machine.id]
      );
    }
  }
  res.json({ maintenance_log: await dbGet('SELECT * FROM maintenance_logs WHERE id = ?', [id]) });
}));

// Admin Financials: Operator Payroll, Tractor EMIs, 40% Govt Subsidy Claims
financeRouter.get('/financials', requireRoles('admin'), asyncHandler(async (_req, res) => {
  const payroll = await dbAll(
    `SELECT p.*, u.name AS operator_name, u.phone AS operator_phone
     FROM operator_payroll p JOIN users u ON u.id = p.operator_id ORDER BY p.status DESC, p.id DESC`
  );
  const emis = await dbAll(
    `SELECT e.*, m.code AS machine_code, m.name AS machine_name
     FROM machine_emis e JOIN machines m ON m.id = e.machine_id ORDER BY e.status DESC, e.due_date ASC`
  );
  const subsidies = await dbAll(
    `SELECT s.*, m.code AS machine_code, m.name AS machine_name
     FROM subsidy_claims s JOIN machines m ON m.id = s.machine_id ORDER BY s.id DESC`
  );
  res.json({ payroll, emis, subsidies });
}));

financeRouter.patch('/payroll/:id/pay', requireRoles('admin'), asyncHandler(async (req, res) => {
  await dbRun("UPDATE operator_payroll SET status = 'paid', paid_at = ? WHERE id = ?", [new Date().toISOString().slice(0, 10), Number(req.params.id)]);
  res.json({ ok: true });
}));

financeRouter.patch('/emis/:id/pay', requireRoles('admin'), asyncHandler(async (req, res) => {
  await dbRun("UPDATE machine_emis SET status = 'paid', paid_at = ? WHERE id = ?", [new Date().toISOString().slice(0, 10), Number(req.params.id)]);
  res.json({ ok: true });
}));

financeRouter.patch('/subsidies/:id', requireRoles('admin'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await dbGet('SELECT * FROM subsidy_claims WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Subsidy claim not found' });
  const { status, notes } = req.body || {};
  await dbRun(
    'UPDATE subsidy_claims SET status = ?, notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [status || existing.status, notes !== undefined ? notes : existing.notes, id]
  );
  res.json({ subsidy: await dbGet('SELECT * FROM subsidy_claims WHERE id = ?', [id]) });
}));

// Owner / Manager Dashboard Analytics (Today / Week / Season)
financeRouter.get('/dashboard/owner', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const range = ['today', 'week', 'season'].includes(req.query.range) ? req.query.range : 'season';
  const daysBack = range === 'today' ? 0 : range === 'week' ? 7 : 365;
  const cutoffIso = new Date(Date.now() - daysBack * 86400000).toISOString().slice(0, 10);

  const billed = await dbGet(
    `SELECT COALESCE(SUM(total_amount), 0) AS total_billed,
            COALESCE(SUM(paid_amount), 0) AS total_collected,
            COALESCE(SUM(due_amount), 0) AS total_dues
     FROM invoices
     WHERE substr(CAST(created_at AS TEXT), 1, 10) >= ?`,
    [cutoffIso]
  );

  const fuelSpend = await dbGet(
    `SELECT COALESCE(SUM(total_cost), 0) AS fuel_cost, COALESCE(SUM(liters), 0) AS liters
     FROM fuel_logs WHERE substr(CAST(filled_at AS TEXT), 1, 10) >= ?`,
    [cutoffIso]
  );

  const maintSpend = await dbGet(
    `SELECT COALESCE(SUM(parts_cost + labor_cost), 0) AS maint_cost
     FROM maintenance_logs WHERE substr(CAST(created_at AS TEXT), 1, 10) >= ?`,
    [cutoffIso]
  );

  const jobsSummary = await dbGet(
    `SELECT COUNT(*) AS completed_jobs,
            COALESCE(SUM(worked_hours), 0) AS worked_hours,
            COALESCE(SUM(idle_stuck_hours), 0) AS idle_hours,
            COALESCE(SUM(actual_area_acres), 0) AS area_acres
     FROM job_logs WHERE substr(CAST(completed_at AS TEXT), 1, 10) >= ?`,
    [cutoffIso]
  );

  const rawMachinePerf = await dbAll(
    `SELECT m.id, m.code, m.name, m.category, m.status, m.engine_hours, m.next_service_hours,
            COALESCE((SELECT SUM(jl.billable_amount) FROM job_logs jl WHERE jl.machine_id = m.id AND substr(CAST(jl.completed_at AS TEXT), 1, 10) >= ?), 0) AS revenue,
            COALESCE((SELECT SUM(fl.total_cost) FROM fuel_logs fl WHERE fl.machine_id = m.id AND substr(CAST(fl.filled_at AS TEXT), 1, 10) >= ?), 0) AS fuel_cost,
            COALESCE((SELECT SUM(ml.parts_cost + ml.labor_cost) FROM maintenance_logs ml WHERE ml.machine_id = m.id AND substr(CAST(ml.created_at AS TEXT), 1, 10) >= ?), 0) AS maint_cost,
            COALESCE((SELECT SUM(jl.worked_hours) FROM job_logs jl WHERE jl.machine_id = m.id AND substr(CAST(jl.completed_at AS TEXT), 1, 10) >= ?), 0) AS worked_hours,
            COALESCE((SELECT SUM(jl.idle_stuck_hours) FROM job_logs jl WHERE jl.machine_id = m.id AND substr(CAST(jl.completed_at AS TEXT), 1, 10) >= ?), 0) AS idle_hours
     FROM machines m
     ORDER BY revenue DESC, m.code ASC`,
    [cutoffIso, cutoffIso, cutoffIso, cutoffIso, cutoffIso]
  );

  const machinePerf = rawMachinePerf.map((m) => {
    const rev = Number(m.revenue || 0);
    const fuel = Number(m.fuel_cost || 0);
    const maint = Number(m.maint_cost || 0);
    const worked = Number(m.worked_hours || 0);
    const idle = Number(m.idle_hours || 0);
    return {
      ...m,
      revenue: rev,
      fuel_cost: fuel,
      maint_cost: maint,
      worked_hours: worked,
      idle_hours: idle,
      running_cost: round2(fuel + maint),
      net_profit: round2(rev - (fuel + maint)),
      utilization_pct: worked + idle > 0 ? Math.round((worked / (worked + idle)) * 100) : (m.status === 'busy' ? 75 : 0),
    };
  });

  const villageDues = await dbAll(
    `SELECT v.id, v.name, v.name_hi,
            COUNT(DISTINCT i.farmer_id) AS farmers_with_dues,
            COALESCE(SUM(i.total_amount), 0) AS total_billed,
            COALESCE(SUM(i.paid_amount), 0) AS total_paid,
            COALESCE(SUM(i.due_amount), 0) AS due_amount
     FROM villages v
     LEFT JOIN invoices i ON i.village_id = v.id
     GROUP BY v.id, v.name, v.name_hi
     ORDER BY due_amount DESC, v.name ASC`
  );

  const fleetCounts = await dbAll('SELECT status, COUNT(*) AS count FROM machines GROUP BY status');

  const overdueTools = Number((await dbGet("SELECT COUNT(*) AS c FROM tool_rentals WHERE status = 'overdue'"))?.c || 0);
  const lowStockParts = Number((await dbGet('SELECT COUNT(*) AS c FROM spare_parts WHERE quantity <= min_threshold'))?.c || 0);
  const openBreakdowns = Number((await dbGet("SELECT COUNT(*) AS c FROM maintenance_logs WHERE type = 'breakdown' AND status != 'resolved'"))?.c || 0);
  const draftVoiceBookings = Number((await dbGet("SELECT COUNT(*) AS c FROM bookings WHERE status = 'draft'"))?.c || 0);
  const pendingEmiTotal = Number((await dbGet("SELECT COALESCE(SUM(emi_amount), 0) AS t FROM machine_emis WHERE status = 'pending'"))?.t || 0);
  const pendingSubsidyTotal = Number((await dbGet("SELECT COALESCE(SUM(claim_amount), 0) AS t FROM subsidy_claims WHERE status != 'disbursed'"))?.t || 0);
  const pendingPayrollTotal = Number((await dbGet("SELECT COALESCE(SUM(gross_pay), 0) AS t FROM operator_payroll WHERE status = 'pending'"))?.t || 0);

  const totalCost = round2(Number(fuelSpend?.fuel_cost || 0) + Number(maintSpend?.maint_cost || 0));
  const netProfit = round2(Number(billed?.total_billed || 0) - totalCost);

  res.json({
    range,
    season_name: await getSetting('season_name', 'Rabi 2026 (Wheat)'),
    kpis: {
      revenue: round2(billed?.total_billed || 0),
      collected: round2(billed?.total_collected || 0),
      khata_dues: round2(billed?.total_dues || 0),
      fuel_cost: round2(fuelSpend?.fuel_cost || 0),
      fuel_liters: round2(fuelSpend?.liters || 0),
      maint_cost: round2(maintSpend?.maint_cost || 0),
      running_cost: totalCost,
      net_profit: netProfit,
      completed_jobs: Number(jobsSummary?.completed_jobs || 0),
      worked_hours: round2(jobsSummary?.worked_hours || 0),
      idle_hours: round2(jobsSummary?.idle_hours || 0),
      area_acres: round2(jobsSummary?.area_acres || 0),
      pending_emi_total: round2(pendingEmiTotal),
      pending_subsidy_total: round2(pendingSubsidyTotal),
      pending_payroll_total: round2(pendingPayrollTotal),
    },
    alerts: {
      overdue_tools: overdueTools,
      low_stock_parts: lowStockParts,
      open_breakdowns: openBreakdowns,
      draft_voice_bookings: draftVoiceBookings,
    },
    fleet_counts: fleetCounts,
    machine_performance: machinePerf,
    village_dues: villageDues,
  });
}));

// Export village dues report as CSV
financeRouter.get('/reports/village-dues.csv', requireRoles('admin', 'manager'), asyncHandler(async (_req, res) => {
  const rows = await dbAll(
    `SELECT v.name AS village, v.name_hi AS village_hi,
            COUNT(DISTINCT i.farmer_id) AS farmers,
            COALESCE(SUM(i.total_amount), 0) AS billed,
            COALESCE(SUM(i.paid_amount), 0) AS paid,
            COALESCE(SUM(i.due_amount), 0) AS due
     FROM villages v
     LEFT JOIN invoices i ON i.village_id = v.id
     GROUP BY v.id, v.name, v.name_hi
     ORDER BY due DESC`
  );
  const header = ['Village', 'Village (Hindi)', 'Farmers', 'Total Billed (INR)', 'Collected (INR)', 'Khata Due (INR)'].join(',');
  const lines = rows.map((r) => [r.village, r.village_hi, r.farmers, r.billed, r.paid, r.due].map(csvEscape).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="dharti-village-dues.csv"');
  res.send([header, ...lines].join('\n'));
}));

// Admin: Create Staff Account
financeRouter.post('/staff', requireRoles('admin'), asyncHandler(async (req, res) => {
  const { name, phone, email, password = 'dharti123', role = 'operator', village_id, hourly_wage = 150 } = req.body || {};
  if (!name || !phone || !['admin', 'manager', 'operator'].includes(role)) {
    return res.status(400).json({ error: 'Name, phone, and valid role are required' });
  }
  const info = await dbRun(
    `INSERT INTO users (name, phone, email, password_hash, role, village_id, hourly_wage)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [name.trim(), phone.trim(), email || null, hashPassword(password), role, village_id ? Number(village_id) : null, Number(hourly_wage) || 150]
  );
  res.status(201).json({
    staff: await dbGet('SELECT id, name, phone, email, role, village_id, hourly_wage FROM users WHERE id = ?', [info.lastInsertRowid]),
  });
}));
