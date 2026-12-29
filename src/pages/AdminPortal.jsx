import React, { useEffect, useState, useCallback } from 'react';
import { Routes, Route, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Tractor, Landmark, ReceiptText, Settings,
  IndianRupee, Fuel, AlertTriangle, Clock, Download, Plus,
  CheckCircle2, Send, Users,
} from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend,
} from 'recharts';
import { AppShell } from '../components/AppShell';
import {
  Card, PageHeader, StatCard, Badge, Button, Modal, InputField, inputCls, useToast,
} from '../components/UI';
import { apiFetch, inr, fmtDate, getToken } from '../lib/api';
import { useAuth } from '../context/AuthContext';

const ADMIN_NAV = [
  { to: '/admin', end: true, label: 'Owner Dashboard', labelHi: 'मालिक डैशबोर्ड', icon: LayoutDashboard },
  { to: '/admin/fleet', label: 'Fleet & Machines', labelHi: 'मशीन बेड़ा', icon: Tractor },
  { to: '/admin/financials', label: 'Payroll, EMIs & Subsidy', labelHi: 'वेतन, EMI व सब्सिडी', icon: Landmark },
  { to: '/admin/billing', label: '0% GST Bills & Khata', labelHi: 'बिल व खाता', icon: ReceiptText },
  { to: '/admin/settings', label: 'Rates & Settings', labelHi: 'दरें और सेटिंग्स', icon: Settings },
];

// -------- 1. Owner Dashboard --------
function AdminOverview() {
  const [range, setRange] = useState('season');
  const [data, setData] = useState(null);
  const { push } = useToast();
  const navigate = useNavigate();

  const load = useCallback(() => {
    apiFetch(`/api/dashboard/owner?range=${range}`)
      .then(setData)
      .catch((e) => push(e.message, 'error'));
  }, [range, push]);

  useEffect(() => {
    load();
  }, [load]);

  const exportCsv = async () => {
    try {
      const res = await fetch('/api/reports/village-dues.csv', {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dharti-village-dues-${range}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      push('Village dues CSV report downloaded');
    } catch (e) {
      push(e.message, 'error');
    }
  };

  const chartData = (data?.machine_performance || [])
    .filter((m) => m.revenue > 0 || m.running_cost > 0)
    .slice(0, 8)
    .map((m) => ({
      code: m.code,
      Revenue: Math.round(m.revenue),
      Cost: Math.round(m.running_cost),
    }));

  const k = data?.kpis || {};
  const alerts = data?.alerts || {};

  return (
    <div className="space-y-6">
      <PageHeader
        title="Owner Dashboard"
        subtitle={`${data?.season_name || 'Rabi 2026'} · Profit, idle time & village dues at a glance`}
        actions={
          <>
            <div className="inline-flex rounded-xl bg-white border border-borderline p-1">
              {['today', 'week', 'season'].map((r) => (
                <button
                  key={r}
                  onClick={() => setRange(r)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                    range === r ? 'bg-brand-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            <Button variant="secondary" size="sm" onClick={exportCsv}>
              <Download className="w-3.5 h-3.5" /> Export Village Dues
            </Button>
          </>
        }
      />

      {/* Action Alerts strip (only shows when relevant) */}
      {(alerts.open_breakdowns > 0 || alerts.overdue_tools > 0 || alerts.low_stock_parts > 0 || alerts.draft_voice_bookings > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {alerts.open_breakdowns > 0 && (
            <button onClick={() => navigate('/admin/fleet')} className="text-left rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-3 hover:bg-red-100/70 transition-colors">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
              <div>
                <p className="text-xs font-bold text-red-900">{alerts.open_breakdowns} Breakdown Alert</p>
                <p className="text-[11px] text-red-700">Waiting farmers notified</p>
              </div>
            </button>
          )}
          {alerts.overdue_tools > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-center gap-3">
              <Clock className="w-5 h-5 text-harvest-600 shrink-0" />
              <div>
                <p className="text-xs font-bold text-amber-900">{alerts.overdue_tools} Overdue Small Tool(s)</p>
                <p className="text-[11px] text-amber-800">₹300/day auto late fee active</p>
              </div>
            </div>
          )}
          {alerts.low_stock_parts > 0 && (
            <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-orange-600 shrink-0" />
              <div>
                <p className="text-xs font-bold text-orange-900">{alerts.low_stock_parts} Low-Stock Spare(s)</p>
                <p className="text-[11px] text-orange-800">Restock before harvest rush</p>
              </div>
            </div>
          )}
          {alerts.draft_voice_bookings > 0 && (
            <div className="rounded-xl border border-purple-200 bg-purple-50 px-4 py-3 flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-purple-600 shrink-0" />
              <div>
                <p className="text-xs font-bold text-purple-900">{alerts.draft_voice_bookings} Voice Booking Draft(s)</p>
                <p className="text-[11px] text-purple-800">Ready for manager approval</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Primary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Revenue (0% GST)"
          value={inr(k.revenue)}
          hint={`Collected: ${inr(k.collected)}`}
          icon={IndianRupee}
        />
        <StatCard
          label="Running Cost"
          value={inr(k.running_cost)}
          hint={`Diesel ${inr(k.fuel_cost)} · Maint ${inr(k.maint_cost)}`}
          icon={Fuel}
          tone="amber"
        />
        <StatCard
          label="Net Operating Profit"
          value={inr(k.net_profit)}
          hint={`${k.completed_jobs || 0} completed jobs · ${k.area_acres || 0} ac`}
          icon={LayoutDashboard}
          tone={k.net_profit >= 0 ? 'default' : 'red'}
        />
        <StatCard
          label="Total Khata Dues"
          value={inr(k.khata_dues)}
          hint="Tied to Harvest-to-Mandi dates"
          icon={ReceiptText}
          tone="red"
        />
      </div>

      {/* Financial Commitments Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">Pending Tractor/Harvester EMIs</p>
            <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">{inr(k.pending_emi_total)}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/admin/financials')}>View</Button>
        </Card>
        <Card className="p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">40% Govt Subsidy Receivable</p>
            <p className="text-lg font-bold text-emerald-700 tabular-nums mt-0.5">{inr(k.pending_subsidy_total)}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/admin/financials')}>Track</Button>
        </Card>
        <Card className="p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">Pending Operator Payroll</p>
            <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">{inr(k.pending_payroll_total)}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/admin/financials')}>Pay</Button>
        </Card>
      </div>

      {/* Chart + Village Dues */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <Card className="lg:col-span-3 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Revenue vs Cost per Machine</h2>
              <p className="text-xs text-slate-500">Which machines made money vs diesel & repair spend</p>
            </div>
          </div>
          {chartData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400">
              No completed jobs in this time range yet. Try "Season".
            </div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eef1eb" />
                  <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip formatter={(v) => inr(v)} contentStyle={{ borderRadius: 12, borderColor: '#e4e7e0', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="Revenue" fill="#1e4631" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Cost" fill="#c88a1e" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-2 p-5">
          <h2 className="text-base font-bold text-slate-900 mb-1">Dues Grouped by Village</h2>
          <p className="text-xs text-slate-500 mb-4">Indore service area khata balances</p>
          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {(data?.village_dues || []).map((v) => (
              <div key={v.id} className="flex items-center justify-between p-2.5 rounded-xl bg-canvas">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {v.name} <span className="text-xs font-normal text-slate-500">({v.name_hi})</span>
                  </p>
                  <p className="text-[11px] text-slate-500">Billed: {inr(v.total_billed)} · Paid: {inr(v.total_paid)}</p>
                </div>
                <p className={`text-sm font-bold tabular-nums shrink-0 ${v.due_amount > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                  {inr(v.due_amount)}
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Machine Profitability & Idle Time Table */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-borderline">
          <h2 className="text-base font-bold text-slate-900">Machine Utilization, Idle Time & Profit</h2>
          <p className="text-xs text-slate-500">Engine hours, idle/stuck time, and true margin per machine</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-canvas text-xs text-slate-500 uppercase tracking-wide">
              <tr>
                <th className="text-left px-5 py-3 font-semibold">Machine</th>
                <th className="text-left px-4 py-3 font-semibold">Status</th>
                <th className="text-right px-4 py-3 font-semibold">Worked / Idle</th>
                <th className="text-right px-4 py-3 font-semibold">Revenue</th>
                <th className="text-right px-4 py-3 font-semibold">Cost</th>
                <th className="text-right px-5 py-3 font-semibold">Net Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderline">
              {(data?.machine_performance || []).slice(0, 12).map((m) => (
                <tr key={m.id} className="hover:bg-slate-50/60">
                  <td className="px-5 py-3">
                    <p className="font-semibold text-slate-900">{m.code} — {m.name}</p>
                    <p className="text-[11px] text-slate-500 capitalize">{m.category.replace('_', ' ')} · {m.engine_hours} eng hrs</p>
                  </td>
                  <td className="px-4 py-3"><Badge status={m.status} /></td>
                  <td className="px-4 py-3 text-right tabular-nums text-xs">
                    <span className="font-semibold text-slate-800">{m.worked_hours}h</span>
                    <span className="text-slate-400"> / </span>
                    <span className={m.idle_hours > 0 ? 'text-amber-700 font-semibold' : 'text-slate-500'}>{m.idle_hours}h idle</span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums font-medium">{inr(m.revenue)}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-600">{inr(m.running_cost)}</td>
                  <td className={`px-5 py-3 text-right tabular-nums font-bold ${m.net_profit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                    {inr(m.net_profit)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// -------- 2. Fleet Master --------
function AdminFleet() {
  const [machines, setMachines] = useState([]);
  const [villages, setVillages] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', category: 'tractor', model: '', purchase_price: '', service_interval_hours: 250, home_village_id: '' });
  const { push } = useToast();

  const load = useCallback(() => {
    apiFetch('/api/machines').then((d) => setMachines(d.machines || [])).catch(() => {});
    apiFetch('/api/villages').then((d) => {
      setVillages(d.villages || []);
      if (d.villages?.[0]) setForm((f) => ({ ...f, home_village_id: f.home_village_id || d.villages[0].id }));
    }).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  const addMachine = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/machines', { method: 'POST', body: form });
      push('Machine added to fleet');
      setOpen(false);
      setForm({ code: '', name: '', category: 'tractor', model: '', purchase_price: '', service_interval_hours: 250, home_village_id: villages[0]?.id || '' });
      load();
    } catch (err) {
      push(err.message, 'error');
    }
  };

  const counts = machines.reduce((acc, m) => {
    acc[m.category] = (acc[m.category] || 0) + 1;
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fleet & Machines"
        subtitle={`${counts.tractor || 0} Tractors · ${counts.seed_drill || 0} Seed Drills · ${counts.combine_harvester || 0} Combines · ${counts.straw_reaper || 0} Straw Reapers`}
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="w-4 h-4" /> Add Machine
          </Button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {machines.map((m) => {
          const pct = Math.min(100, Math.round(((m.engine_hours - m.last_service_hours) / (m.service_interval_hours || 250)) * 100));
          return (
            <Card key={m.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-brand-700">{m.code}</p>
                  <p className="text-base font-bold text-slate-900">{m.name}</p>
                  <p className="text-xs text-slate-500 capitalize">{m.category.replace('_', ' ')} · {m.home_village_name || 'Indore'}</p>
                </div>
                <Badge status={m.status} />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Engine Hours to Service</span>
                  <span className={`font-semibold tabular-nums ${m.service_overdue ? 'text-red-700' : 'text-slate-800'}`}>
                    {m.engine_hours} / {m.next_service_hours} hr
                  </span>
                </div>
                <div className="h-2 rounded-full bg-canvas overflow-hidden">
                  <div
                    className={`h-full rounded-full ${m.service_overdue ? 'bg-red-500' : pct > 80 ? 'bg-amber-500' : 'bg-brand-600'}`}
                    style={{ width: `${Math.max(4, pct)}%` }}
                  />
                </div>
                {m.service_overdue === 1 && (
                  <p className="text-[11px] font-semibold text-red-700">
                    Preventive service overdue by {Math.abs(m.hours_until_service)} engine hours
                  </p>
                )}
              </div>
              <div className="pt-2 border-t border-borderline flex items-center justify-between text-xs text-slate-500">
                <span>Value: {inr(m.purchase_price)}</span>
                <span>Fuel norm: {m.hourly_fuel_norm || '—'} L/hr</span>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Add Fleet Machine">
        <form onSubmit={addMachine} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <InputField label="Machine Code">
              <input className={inputCls} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="TR-09" required />
            </InputField>
            <InputField label="Category">
              <select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="tractor">Tractor</option>
                <option value="seed_drill">Seed Drill</option>
                <option value="combine_harvester">Combine Harvester</option>
                <option value="straw_reaper">Straw Reaper</option>
              </select>
            </InputField>
          </div>
          <InputField label="Machine Name">
            <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Swaraj 744 FE" required />
          </InputField>
          <div className="grid grid-cols-2 gap-3">
            <InputField label="Purchase Price (₹)">
              <input type="number" className={inputCls} value={form.purchase_price} onChange={(e) => setForm({ ...form, purchase_price: e.target.value })} />
            </InputField>
            <InputField label="Service Interval (Engine Hrs)">
              <input type="number" className={inputCls} value={form.service_interval_hours} onChange={(e) => setForm({ ...form, service_interval_hours: e.target.value })} />
            </InputField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Save Machine</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// -------- 3. Payroll, EMIs & 40% Subsidy Claims --------
function AdminFinancials() {
  const [data, setData] = useState({ payroll: [], emis: [], subsidies: [] });
  const { push } = useToast();

  const load = useCallback(() => {
    apiFetch('/api/financials').then(setData).catch((e) => push(e.message, 'error'));
  }, [push]);

  useEffect(() => { load(); }, [load]);

  const payPayroll = async (id) => {
    await apiFetch(`/api/payroll/${id}/pay`, { method: 'PATCH' });
    push('Operator payroll marked paid');
    load();
  };

  const payEmi = async (id) => {
    await apiFetch(`/api/emis/${id}/pay`, { method: 'PATCH' });
    push('Loan EMI marked paid');
    load();
  };

  const updateSubsidy = async (id, status) => {
    await apiFetch(`/api/subsidies/${id}`, { method: 'PATCH', body: { status } });
    push(`Subsidy claim updated to ${status}`);
    load();
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Payroll, Loan EMIs & 40% Subsidy" subtitle="Complete owner financial obligations and government claims in one view" />

      {/* 40% Subsidy Claims */}
      <Card className="p-5 space-y-4">
        <h2 className="text-base font-bold text-slate-900">40% Govt Subsidy Claims</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.subsidies.map((s) => (
            <div key={s.id} className="rounded-xl border border-borderline p-4 space-y-2.5 bg-canvas/50">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-brand-700">{s.machine_code} — {s.machine_name}</p>
                  <p className="text-sm font-bold text-slate-900">{s.scheme_name}</p>
                  <p className="text-[11px] text-slate-500">App #{s.application_no} · Expected {fmtDate(s.expected_date)}</p>
                </div>
                <Badge status={s.status} />
              </div>
              <div className="flex items-center justify-between text-xs pt-2 border-t border-borderline">
                <span>Cost: {inr(s.machine_cost)} · <strong>{s.claim_pct}% Claim: {inr(s.claim_amount)}</strong></span>
                <select
                  value={s.status}
                  onChange={(e) => updateSubsidy(s.id, e.target.value)}
                  className="rounded-lg border border-borderline bg-white px-2 py-1 text-xs font-semibold"
                >
                  <option value="submitted">Submitted</option>
                  <option value="verified">Verified</option>
                  <option value="approved">Approved</option>
                  <option value="disbursed">Disbursed</option>
                </select>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Tractor / Harvester EMIs */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-borderline">
          <h2 className="text-base font-bold text-slate-900">Tractor & Harvester Loan EMIs</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-canvas text-xs text-slate-500 uppercase">
              <tr>
                <th className="text-left px-5 py-3">Machine</th>
                <th className="text-left px-4 py-3">Lender</th>
                <th className="text-left px-4 py-3">Due Date</th>
                <th className="text-right px-4 py-3">EMI Amount</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-right px-5 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderline">
              {data.emis.map((e) => (
                <tr key={e.id}>
                  <td className="px-5 py-3 font-semibold">{e.machine_code} — {e.machine_name}</td>
                  <td className="px-4 py-3 text-slate-600">{e.lender}</td>
                  <td className="px-4 py-3 text-slate-600">{fmtDate(e.due_date)}</td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums">{inr(e.emi_amount)}</td>
                  <td className="px-4 py-3"><Badge status={e.status} /></td>
                  <td className="px-5 py-3 text-right">
                    {e.status === 'pending' && (
                      <Button size="sm" onClick={() => payEmi(e.id)}>Mark Paid</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Operator Payroll */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-borderline">
          <h2 className="text-base font-bold text-slate-900">Operator Payroll (By Engine Hours)</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-canvas text-xs text-slate-500 uppercase">
              <tr>
                <th className="text-left px-5 py-3">Operator</th>
                <th className="text-left px-4 py-3">Period</th>
                <th className="text-right px-4 py-3">Hours / Jobs</th>
                <th className="text-right px-4 py-3">Rate</th>
                <th className="text-right px-4 py-3">Gross Pay</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-right px-5 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderline">
              {data.payroll.map((p) => (
                <tr key={p.id}>
                  <td className="px-5 py-3 font-semibold">{p.operator_name}</td>
                  <td className="px-4 py-3 text-slate-600">{p.period_label}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{p.logged_hours}h / {p.jobs_completed} jobs</td>
                  <td className="px-4 py-3 text-right tabular-nums">{inr(p.hourly_rate)}/hr</td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums">{inr(p.gross_pay)}</td>
                  <td className="px-4 py-3"><Badge status={p.status} /></td>
                  <td className="px-5 py-3 text-right">
                    {p.status === 'pending' && (
                      <Button size="sm" onClick={() => payPayroll(p.id)}>Pay Now</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// -------- 4. Shared Billing & Khata View (also reused in Manager portal!) --------
export function BillingKhataView() {
  const [invoices, setInvoices] = useState([]);
  const [payModal, setPayModal] = useState(null);
  const [payForm, setPayForm] = useState({ amount: '', mode: 'upi', reference_no: '' });
  const { push } = useToast();

  const load = useCallback(() => {
    apiFetch('/api/invoices').then((d) => setInvoices(d.invoices || [])).catch((e) => push(e.message, 'error'));
  }, [push]);

  useEffect(() => { load(); }, [load]);

  const recordPay = async (e) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/invoices/${payModal.id}/payments`, { method: 'POST', body: payForm });
      push('Payment recorded and khata updated');
      setPayModal(null);
      load();
    } catch (err) {
      push(err.message, 'error');
    }
  };

  const sendReminder = async (id) => {
    try {
      await apiFetch(`/api/invoices/${id}/remind`, { method: 'POST' });
      push('Hindi WhatsApp khata reminder sent!');
    } catch (err) {
      push(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Consolidated 0% GST Invoices & Khata"
        subtitle="Agricultural machinery hire is 0% GST exempt · Credit tied to Harvest-to-Mandi dates"
      />
      <div className="space-y-3">
        {invoices.map((inv) => (
          <Card key={inv.id} className="p-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-slate-900">{inv.invoice_no}</span>
                  <Badge status={inv.status} />
                  <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">0% GST Exempt</span>
                </div>
                <p className="text-sm font-semibold text-slate-800 mt-1">
                  {inv.farmer_name} <span className="font-normal text-slate-500">· {inv.village_name} · {inv.farmer_phone}</span>
                </p>
                <p className="text-xs text-slate-500">Mandi Credit Due Date: <strong className="text-slate-700">{fmtDate(inv.due_date)}</strong></p>
              </div>
              <div className="flex items-center gap-4">
                <div className="text-right">
                  <p className="text-xs text-slate-500">Total / Paid / Due</p>
                  <p className="text-sm font-bold tabular-nums">
                    {inr(inv.total_amount)} <span className="text-emerald-700">/ {inr(inv.paid_amount)}</span> <span className={inv.due_amount > 0 ? 'text-red-700' : 'text-slate-400'}>/ {inr(inv.due_amount)}</span>
                  </p>
                </div>
                {inv.due_amount > 0 && (
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => sendReminder(inv.id)} title="Send Hindi WhatsApp reminder">
                      <Send className="w-3.5 h-3.5" /> Remind
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        setPayModal(inv);
                        setPayForm({ amount: String(inv.due_amount), mode: 'upi', reference_no: '' });
                      }}
                    >
                      Record Pay
                    </Button>
                  </div>
                )}
              </div>
            </div>
            {inv.items?.length > 0 && (
              <div className="mt-3 pt-3 border-t border-borderline space-y-1">
                {inv.items.map((it) => (
                  <div key={it.id} className="flex items-center justify-between text-xs text-slate-600">
                    <span>{it.description} ({it.quantity} {it.unit} × {inr(it.rate)})</span>
                    <span className="font-semibold text-slate-800 tabular-nums">{inr(it.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ))}
      </div>

      <Modal open={Boolean(payModal)} onClose={() => setPayModal(null)} title={`Record Payment — ${payModal?.invoice_no}`}>
        <form onSubmit={recordPay} className="space-y-4">
          <InputField label="Amount (₹)">
            <input type="number" className={inputCls} value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} required />
          </InputField>
          <InputField label="Payment Mode">
            <select className={inputCls} value={payForm.mode} onChange={(e) => setPayForm({ ...payForm, mode: e.target.value })}>
              <option value="upi">UPI (PhonePe / GPay)</option>
              <option value="cash">Cash in Field / Store</option>
              <option value="khata_adjustment">Khata Adjustment</option>
            </select>
          </InputField>
          <InputField label="Reference No. (Optional)">
            <input className={inputCls} value={payForm.reference_no} onChange={(e) => setPayForm({ ...payForm, reference_no: e.target.value })} placeholder="UPI UTR or receipt number" />
          </InputField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPayModal(null)}>Cancel</Button>
            <Button type="submit">Save Payment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// -------- 5. Settings, Rates, Bigha Converter & Staff --------
function AdminSettings() {
  const { setSettings: setGlobalSettings } = useAuth();
  const [settings, setSettings] = useState({});
  const [rates, setRates] = useState([]);
  const [staff, setStaff] = useState([]);
  const [dbEngine, setDbEngine] = useState('');
  const [staffOpen, setStaffOpen] = useState(false);
  const [staffForm, setStaffForm] = useState({ name: '', phone: '', role: 'operator', hourly_wage: 150 });
  const { push } = useToast();

  const load = useCallback(() => {
    apiFetch('/api/settings').then((d) => {
      setSettings(d.settings || {});
      setRates(d.rates || []);
    }).catch(() => {});
    apiFetch('/api/staff').then((d) => setStaff(d.staff || [])).catch(() => {});
    apiFetch('/api/health').then((d) => setDbEngine(d.database || '')).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  const saveSettings = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/settings', { method: 'PUT', body: { settings } });
      setGlobalSettings((prev) => ({ ...prev, ...res.settings }));
      push('System settings & Bigha-to-Acre factor saved');
    } catch (err) {
      push(err.message, 'error');
    }
  };

  const updateRate = async (rate) => {
    try {
      await apiFetch(`/api/rates/${rate.id}`, {
        method: 'PUT',
        body: { default_rate: rate.default_rate, group_discount_pct: rate.group_discount_pct, deposit_amount: rate.deposit_amount },
      });
      push(`${rate.label} rate updated`);
    } catch (err) {
      push(err.message, 'error');
    }
  };

  const addStaff = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/staff', { method: 'POST', body: staffForm });
      push('Staff account created (default pass: dharti123)');
      setStaffOpen(false);
      setStaffForm({ name: '', phone: '', role: 'operator', hourly_wage: 150 });
      load();
    } catch (err) {
      push(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rates, Bigha Converter & Settings"
        subtitle="Configure local Indore billing rules, Harvest-to-Mandi credit dates, and staff"
        actions={
          dbEngine && (
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border ${
              dbEngine === 'supabase-postgres'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-slate-50 text-slate-700 border-borderline'
            }`}>
              DB: {dbEngine === 'supabase-postgres' ? 'Supabase (PostgreSQL)' : 'SQLite (Local — set DATABASE_URL for Supabase)'}
            </span>
          )
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <h2 className="text-base font-bold text-slate-900 mb-4">District & Credit Rules</h2>
          <form onSubmit={saveSettings} className="space-y-3.5">
            <InputField label="Local Bigha-to-Acre Factor" hint="Indore default: 1 Bigha = 0.625 Acre (change for other districts)">
              <input
                type="number"
                step="0.001"
                className={inputCls}
                value={settings.bigha_to_acre || ''}
                onChange={(e) => setSettings({ ...settings, bigha_to_acre: e.target.value })}
              />
            </InputField>
            <InputField label="Active Crop Season">
              <input
                className={inputCls}
                value={settings.season_name || ''}
                onChange={(e) => setSettings({ ...settings, season_name: e.target.value })}
              />
            </InputField>
            <div className="grid grid-cols-2 gap-3">
              <InputField label="Soybean Mandi Due Date">
                <input type="date" className={inputCls} value={settings.kharif_mandi_due || ''} onChange={(e) => setSettings({ ...settings, kharif_mandi_due: e.target.value })} />
              </InputField>
              <InputField label="Wheat Mandi Due Date">
                <input type="date" className={inputCls} value={settings.rabi_mandi_due || ''} onChange={(e) => setSettings({ ...settings, rabi_mandi_due: e.target.value })} />
              </InputField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <InputField label="Small Tool Deposit (₹)">
                <input type="number" className={inputCls} value={settings.default_deposit || ''} onChange={(e) => setSettings({ ...settings, default_deposit: e.target.value })} />
              </InputField>
              <InputField label="Late Fee / Day (₹)">
                <input type="number" className={inputCls} value={settings.late_fee_per_day || ''} onChange={(e) => setSettings({ ...settings, late_fee_per_day: e.target.value })} />
              </InputField>
            </div>
            <Button type="submit">Save Settings</Button>
          </form>
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="text-base font-bold text-slate-900">Default Pricing & Group Rates (0% GST)</h2>
          {rates.map((r, idx) => (
            <div key={r.id} className="rounded-xl bg-canvas p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-slate-900">{r.label}</p>
                  <p className="text-[11px] text-slate-500">{r.label_hi} · per {r.billing_unit}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => updateRate(r)}>Save</Button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <InputField label={`Rate (₹/${r.billing_unit})`}>
                  <input
                    type="number"
                    className={inputCls}
                    value={r.default_rate}
                    onChange={(e) => {
                      const next = [...rates];
                      next[idx] = { ...r, default_rate: e.target.value };
                      setRates(next);
                    }}
                  />
                </InputField>
                <InputField label="Group Discount (%)">
                  <input
                    type="number"
                    className={inputCls}
                    value={r.group_discount_pct}
                    onChange={(e) => {
                      const next = [...rates];
                      next[idx] = { ...r, group_discount_pct: e.target.value };
                      setRates(next);
                    }}
                  />
                </InputField>
              </div>
            </div>
          ))}
        </Card>
      </div>

      <Card className="p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2"><Users className="w-4 h-4 text-brand-700" /> Staff & Operators</h2>
          <Button size="sm" onClick={() => setStaffOpen(true)}><Plus className="w-3.5 h-3.5" /> Add Staff</Button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {staff.filter((s) => s.role !== 'customer').map((s) => (
            <div key={s.id} className="rounded-xl border border-borderline p-3.5 flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-900">{s.name}</p>
                <p className="text-xs text-slate-500">{s.phone} · {s.role}</p>
              </div>
              {s.role === 'operator' && <span className="text-xs font-semibold text-brand-700">{inr(s.hourly_wage)}/hr</span>}
            </div>
          ))}
        </div>
      </Card>

      <Modal open={staffOpen} onClose={() => setStaffOpen(false)} title="Add Staff / Operator">
        <form onSubmit={addStaff} className="space-y-3.5">
          <InputField label="Full Name">
            <input className={inputCls} value={staffForm.name} onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })} required />
          </InputField>
          <InputField label="Mobile Number">
            <input className={inputCls} value={staffForm.phone} onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })} required />
          </InputField>
          <div className="grid grid-cols-2 gap-3">
            <InputField label="Role">
              <select className={inputCls} value={staffForm.role} onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })}>
                <option value="operator">Field Operator</option>
                <option value="manager">Operations Manager</option>
                <option value="admin">Admin / Owner</option>
              </select>
            </InputField>
            <InputField label="Hourly Wage (₹)">
              <input type="number" className={inputCls} value={staffForm.hourly_wage} onChange={(e) => setStaffForm({ ...staffForm, hourly_wage: e.target.value })} />
            </InputField>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setStaffOpen(false)}>Cancel</Button>
            <Button type="submit">Create Account</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default function AdminPortal() {
  return (
    <AppShell navItems={ADMIN_NAV} title="Owner / Admin Console" subtitle="Dharti Agri Rentals · Executive Control">
      <Routes>
        <Route index element={<AdminOverview />} />
        <Route path="fleet" element={<AdminFleet />} />
        <Route path="financials" element={<AdminFinancials />} />
        <Route path="billing" element={<BillingKhataView />} />
        <Route path="settings" element={<AdminSettings />} />
      </Routes>
    </AppShell>
  );
}
