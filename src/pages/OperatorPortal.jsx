import React, { useEffect, useState, useCallback } from 'react';
import { Routes, Route } from 'react-router-dom';
import {
  Tractor, Fuel, AlertTriangle, Wallet, Wifi, WifiOff, RefreshCw,
  CheckCircle2, Play, Camera, Phone, MapPin, Clock,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import {
  Card, PageHeader, StatCard, Badge, Button, Modal, InputField, inputCls,
  useToast, SignaturePad, EmptyState,
} from '../components/UI';
import {
  apiFetch, inr, fmtDate, fmtDateTime, readFileAsDataUrl,
  getOfflineQueue, pushOfflineQueue, setOfflineQueue,
} from '../lib/api';

const OPERATOR_NAV = [
  { to: '/operator', end: true, label: 'My Field Jobs', shortLabel: 'Jobs', labelHi: 'मेरे काम', icon: Tractor },
  { to: '/operator/fuel', label: 'Diesel Ledger', shortLabel: 'Diesel', labelHi: 'डीज़ल खाता', icon: Fuel },
  { to: '/operator/breakdown', label: 'Breakdown Alert', shortLabel: 'Alert', labelHi: 'खराबी अलर्ट', icon: AlertTriangle },
  { to: '/operator/payroll', label: 'Hours & Payroll', shortLabel: 'Payroll', labelHi: 'वेतन', icon: Wallet },
];

// Shared Offline-First Sync Banner
function OfflineBanner({ onSynced }) {
  const [offlineMode, setOfflineMode] = useState(!navigator.onLine);
  const [queue, setQueue] = useState(getOfflineQueue());
  const [syncing, setSyncing] = useState(false);
  const { push } = useToast();

  useEffect(() => {
    const goOnline = () => setOfflineMode(false);
    const goOffline = () => setOfflineMode(true);
    const refreshQ = () => setQueue(getOfflineQueue());
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    window.addEventListener('dharti-queue-change', refreshQ);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('dharti-queue-change', refreshQ);
    };
  }, []);

  const syncNow = async () => {
    if (!queue.length) return;
    setSyncing(true);
    try {
      const res = await apiFetch('/api/operator/sync', { method: 'POST', body: { items: queue } });
      const failedIds = new Set((res.results || []).filter((r) => !r.ok).map((r) => r.client_id));
      const remaining = queue.filter((q) => failedIds.has(q.client_id));
      setOfflineQueue(remaining);
      setQueue(remaining);
      window.dispatchEvent(new Event('dharti-queue-change'));
      push(`Synced ${res.synced} offline record(s)${res.failed ? `, ${res.failed} failed` : ''}`);
      if (onSynced) onSynced();
    } catch (err) {
      push(err.message, 'error');
    } finally {
      setSyncing(false);
    }
  };

  if (!offlineMode && queue.length === 0) return null;

  return (
    <div className={`rounded-2xl border p-3.5 mb-5 flex flex-wrap items-center justify-between gap-3 ${
      offlineMode ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-sky-50 border-sky-200 text-sky-900'
    }`}>
      <div className="flex items-center gap-2.5 text-xs">
        {offlineMode ? <WifiOff className="w-4 h-4 shrink-0" /> : <Wifi className="w-4 h-4 shrink-0" />}
        <div>
          <p className="font-bold">
            {offlineMode ? 'Low-Network Offline Mode Active' : 'Back Online — Records Ready to Sync'}
          </p>
          <p className="opacity-85">
            {queue.length} saved item(s) stored safely on this phone.
          </p>
        </div>
      </div>
      {queue.length > 0 && (
        <Button size="sm" variant="secondary" disabled={offlineMode || syncing} onClick={syncNow}>
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Syncing...' : 'Sync Now'}
        </Button>
      )}
    </div>
  );
}

// -------- 1. Operator Jobs List & Completion (Meter + Idle + Photo + Farmer Sign-Off) --------
function OperatorJobs() {
  const [data, setData] = useState({ jobs: [], stats: {} });
  const [completeJob, setCompleteJob] = useState(null);
  const [busy, setBusy] = useState(false);
  const [simulateOffline, setSimulateOffline] = useState(false);
  const { push } = useToast();

  const [form, setForm] = useState({
    start_hour_meter: '',
    end_hour_meter: '',
    idle_stuck_hours: '0',
    idle_reason: '',
    actual_area_acres: '',
    farmer_signed_name: '',
    field_photo_data_url: null,
    farmer_signature_data_url: null,
    notes: '',
  });

  const load = useCallback(() => {
    apiFetch('/api/operator/jobs')
      .then((d) => setData(d))
      .catch((e) => push(e.message, 'error'));
  }, [push]);

  useEffect(() => { load(); }, [load]);

  const startJob = async (job) => {
    try {
      await apiFetch(`/api/operator/jobs/${job.id}/start`, { method: 'POST' });
      push(`Started ${job.booking_code}`);
      load();
    } catch (err) {
      push(err.message, 'error');
    }
  };

  const openComplete = (job) => {
    const startEst = Number(job.machine_engine_hours || 500);
    setCompleteJob(job);
    setForm({
      start_hour_meter: String(startEst),
      end_hour_meter: String((startEst + Number(job.estimated_units || 2)).toFixed(1)),
      idle_stuck_hours: '0',
      idle_reason: '',
      actual_area_acres: String(job.area_acres || job.estimated_units || 3),
      farmer_signed_name: job.farmer_name || '',
      field_photo_data_url: null,
      farmer_signature_data_url: null,
      notes: '',
    });
  };

  const submitComplete = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (simulateOffline || !navigator.onLine) {
        pushOfflineQueue({
          type: 'complete_job',
          booking_id: completeJob.id,
          booking_code: completeJob.booking_code,
          payload: form,
        });
        window.dispatchEvent(new Event('dharti-queue-change'));
        push(`Saved ${completeJob.booking_code} offline on phone! Sync when network returns.`, 'info');
        setCompleteJob(null);
      } else {
        const res = await apiFetch(`/api/operator/jobs/${completeJob.id}/complete`, {
          method: 'POST',
          body: form,
        });
        const extraMsg = res.preventive_maintenance_triggered
          ? ' · Preventive service auto-triggered!'
          : '';
        push(`Job completed! 0% GST Bill updated (${inr(res.job_log?.billable_amount)})${extraMsg}`);
        setCompleteJob(null);
        load();
      }
    } catch (err) {
      push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const activeJobs = data.jobs.filter((j) => j.status !== 'completed');
  const completedJobs = data.jobs.filter((j) => j.status === 'completed');

  const rawHrs = Math.max(0, (Number(form.end_hour_meter) || 0) - (Number(form.start_hour_meter) || 0));
  const netHrs = Math.max(0, rawHrs - (Number(form.idle_stuck_hours) || 0));
  const estBill = completeJob
    ? (completeJob.unit_label === 'hour' ? netHrs : (Number(form.actual_area_acres) || 0)) * Number(completeJob.unit_rate || 0)
    : 0;

  return (
    <div className="space-y-6">
      <OfflineBanner onSynced={load} />

      <PageHeader
        title="My Field Jobs"
        subtitle="Record hour meters, stuck/idle time, finished-field photo & farmer signature"
        actions={
          <button
            type="button"
            onClick={() => setSimulateOffline((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
              simulateOffline
                ? 'bg-amber-100 border-amber-300 text-amber-900'
                : 'bg-white border-borderline text-slate-600'
            }`}
          >
            {simulateOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
            {simulateOffline ? 'Offline Test ON' : 'Online'}
          </button>
        }
      />

      <div className="grid grid-cols-3 gap-3">
        <StatCard label="Assigned Active" value={activeJobs.length} icon={Tractor} />
        <StatCard label="Completed Jobs" value={data.stats?.completed_jobs || 0} icon={CheckCircle2} />
        <StatCard label="Logged Hours" value={`${Math.round((data.stats?.total_hours || 0) * 10) / 10}h`} icon={Clock} tone="amber" />
      </div>

      {activeJobs.length === 0 ? (
        <Card>
          <EmptyState icon={CheckCircle2} title="All caught up!" subtitle="No pending field jobs assigned right now." />
        </Card>
      ) : (
        <div className="space-y-3">
          {activeJobs.map((job) => (
            <Card key={job.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900">{job.booking_code}</span>
                    <Badge status={job.status} />
                    {job.machine_code && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-brand-50 text-brand-800">
                        {job.machine_code}
                      </span>
                    )}
                  </div>
                  <p className="text-base font-bold text-slate-900 mt-1">{job.service_label} ({job.service_label_hi})</p>
                  <p className="text-xs text-slate-600 mt-0.5">{job.farmer_name} · {job.crop}</p>
                </div>
                <a
                  href={`tel:${job.farmer_phone}`}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-50 text-emerald-800 text-xs font-semibold shrink-0"
                >
                  <Phone className="w-3.5 h-3.5" /> Call
                </a>
              </div>

              <div className="rounded-xl bg-canvas p-3 grid grid-cols-2 gap-2 text-xs">
                <div className="flex items-start gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-brand-700 mt-0.5 shrink-0" />
                  <span><strong>{job.village_name}</strong> ({job.village_name_hi})<br />{job.field_name || 'Saved field'} · {job.area_acres || job.estimated_units} ac</span>
                </div>
                <div>
                  <span className="text-slate-500">Schedule:</span><br />
                  <strong>{job.scheduled_start ? fmtDateTime(job.scheduled_start) : job.requested_date}</strong>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {job.status !== 'in_progress' && (
                  <Button variant="secondary" size="md" className="flex-1" onClick={() => startJob(job)}>
                    <Play className="w-4 h-4" /> Start Job
                  </Button>
                )}
                <Button size="md" className="flex-1" onClick={() => openComplete(job)}>
                  <CheckCircle2 className="w-4 h-4" /> Finish & Farmer Sign-Off
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {completedJobs.length > 0 && (
        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900">Recently Completed Jobs</h2>
          <div className="space-y-2.5">
            {completedJobs.map((j) => (
              <div key={j.id} className="rounded-xl bg-canvas p-3 flex items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-bold text-slate-900">{j.booking_code} · {j.farmer_name} ({j.village_name})</p>
                  <p className="text-slate-500">
                    {j.worked_hours}h worked {j.idle_stuck_hours > 0 ? `(${j.idle_stuck_hours}h idle excl.)` : ''} · {j.actual_area_acres} ac · Signed by {j.farmer_signed_name}
                  </p>
                </div>
                <span className="font-bold text-emerald-700 tabular-nums shrink-0">{inr(j.billable_amount)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Complete Job Modal with Meter, Idle/Stuck Time, Photo & Digital Signature */}
      <Modal
        open={Boolean(completeJob)}
        onClose={() => setCompleteJob(null)}
        title={`Complete Job — ${completeJob?.booking_code}`}
        subtitle={`${completeJob?.service_label} · Idle/stuck time is excluded so farmers never argue over bills`}
        width="max-w-xl"
      >
        {completeJob && (
          <form onSubmit={submitComplete} className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <InputField label="Start Hour Meter">
                <input type="number" step="0.1" className={inputCls} value={form.start_hour_meter} onChange={(e) => setForm({ ...form, start_hour_meter: e.target.value })} required />
              </InputField>
              <InputField label="End Hour Meter">
                <input type="number" step="0.1" className={inputCls} value={form.end_hour_meter} onChange={(e) => setForm({ ...form, end_hour_meter: e.target.value })} required />
              </InputField>
              <InputField label="Idle / Stuck Hrs" className="col-span-2 sm:col-span-1">
                <input type="number" step="0.1" min="0" className={inputCls} value={form.idle_stuck_hours} onChange={(e) => setForm({ ...form, idle_stuck_hours: e.target.value })} />
              </InputField>
            </div>

            {Number(form.idle_stuck_hours) > 0 && (
              <InputField label="Reason for Idle / Stuck Time">
                <input className={inputCls} value={form.idle_reason} onChange={(e) => setForm({ ...form, idle_reason: e.target.value })} placeholder="e.g. Stuck in wet black soil near nala" />
              </InputField>
            )}

            <div className="grid grid-cols-2 gap-3">
              <InputField label="Actual Area Covered (Acres)">
                <input type="number" step="0.1" className={inputCls} value={form.actual_area_acres} onChange={(e) => setForm({ ...form, actual_area_acres: e.target.value })} required />
              </InputField>
              <InputField label="Farmer Name Signing">
                <input className={inputCls} value={form.farmer_signed_name} onChange={(e) => setForm({ ...form, farmer_signed_name: e.target.value })} required />
              </InputField>
            </div>

            <div className="rounded-xl bg-brand-50 border border-brand-200 p-3 flex items-center justify-between text-xs">
              <span className="text-brand-900">
                Billable: <strong>{completeJob.unit_label === 'hour' ? `${netHrs.toFixed(1)} hrs` : `${form.actual_area_acres} acres`}</strong> × {inr(completeJob.unit_rate)} (0% GST)
              </span>
              <span className="text-lg font-extrabold text-brand-900 tabular-nums">{inr(estBill)}</span>
            </div>

            <InputField label="Finished-Field Photo (Proof for billing disputes)">
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-brand-300 text-xs font-semibold text-brand-800 cursor-pointer hover:bg-brand-50">
                  <Camera className="w-4 h-4" /> Capture / Upload Photo
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={async (e) => {
                      const url = await readFileAsDataUrl(e.target.files?.[0]);
                      setForm({ ...form, field_photo_data_url: url });
                    }}
                  />
                </label>
                {form.field_photo_data_url && (
                  <img src={form.field_photo_data_url} alt="Field proof" className="h-12 w-16 rounded-lg object-cover border border-borderline" />
                )}
              </div>
            </InputField>

            <SignaturePad onChange={(dataUrl) => setForm({ ...form, farmer_signature_data_url: dataUrl })} />

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setCompleteJob(null)}>Cancel</Button>
              <Button type="submit" disabled={busy}>
                {simulateOffline ? 'Save Offline on Phone' : busy ? 'Saving...' : 'Confirm & Generate 0% GST Bill'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// -------- 2. Diesel Fuel Ledger --------
function OperatorFuel() {
  const [logs, setLogs] = useState([]);
  const [machines, setMachines] = useState([]);
  const [form, setForm] = useState({ machine_id: '', liters: '', cost_per_liter: '94', meter_reading: '', notes: '' });
  const { push } = useToast();

  const load = useCallback(() => {
    apiFetch('/api/fuel-logs').then((d) => setLogs(d.fuel_logs || [])).catch(() => {});
    apiFetch('/api/machines').then((d) => {
      const heavy = (d.machines || []).filter((m) => m.category === 'tractor' || m.category === 'combine_harvester');
      setMachines(heavy);
      if (heavy[0]) setForm((f) => ({ ...f, machine_id: f.machine_id || String(heavy[0].id) }));
    }).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  const submitFuel = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/fuel-logs', { method: 'POST', body: form });
      push(`Logged ${form.liters}L diesel fill (${inr(Number(form.liters) * Number(form.cost_per_liter))})`);
      setForm({ ...form, liters: '', meter_reading: '', notes: '' });
      load();
    } catch (err) {
      push(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Diesel Fuel Ledger" subtitle="Log every fill against a specific machine to track true cost and stop leakage" />

      <Card className="p-5">
        <h2 className="text-sm font-bold text-slate-900 mb-3">Record Diesel Fill</h2>
        <form onSubmit={submitFuel} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <InputField label="Machine">
            <select className={inputCls} value={form.machine_id} onChange={(e) => setForm({ ...form, machine_id: e.target.value })} required>
              {machines.map((m) => <option key={m.id} value={m.id}>{m.code} — {m.name}</option>)}
            </select>
          </InputField>
          <InputField label="Liters">
            <input type="number" step="0.5" className={inputCls} value={form.liters} onChange={(e) => setForm({ ...form, liters: e.target.value })} placeholder="25" required />
          </InputField>
          <InputField label="₹ / Liter">
            <input type="number" step="0.5" className={inputCls} value={form.cost_per_liter} onChange={(e) => setForm({ ...form, cost_per_liter: e.target.value })} required />
          </InputField>
          <InputField label="Hour Meter (Opt.)">
            <input type="number" step="0.1" className={inputCls} value={form.meter_reading} onChange={(e) => setForm({ ...form, meter_reading: e.target.value })} placeholder="e.g. 1185" />
          </InputField>
          <Button type="submit" className="w-full"><Fuel className="w-4 h-4" /> Log Fill</Button>
        </form>
      </Card>

      <Card className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-borderline">
          <h2 className="text-sm font-bold text-slate-900">Recent Diesel Fills</h2>
        </div>
        <div className="divide-y divide-borderline">
          {logs.map((l) => (
            <div key={l.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-bold text-slate-900">{l.machine_code} — {l.machine_name} {l.booking_code && `(${l.booking_code})`}</p>
                <p className="text-slate-500">{fmtDateTime(l.filled_at)} · {l.meter_reading ? `Meter ${l.meter_reading}h` : 'Tank fill'} {l.notes ? `· ${l.notes}` : ''}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="font-bold text-slate-900 tabular-nums">{l.liters} L</p>
                <p className="text-slate-500 tabular-nums">{inr(l.total_cost)}</p>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

// -------- 3. One-Tap Breakdown Alert --------
function OperatorBreakdown() {
  const [machines, setMachines] = useState([]);
  const [form, setForm] = useState({ machine_id: '', severity: 'critical', description: '' });
  const [sentResult, setSentResult] = useState(null);
  const { push } = useToast();

  useEffect(() => {
    apiFetch('/api/machines').then((d) => {
      setMachines(d.machines || []);
      if (d.machines?.[0]) setForm((f) => ({ ...f, machine_id: String(d.machines[0].id) }));
    }).catch(() => {});
  }, []);

  const triggerAlert = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/operator/breakdown', { method: 'POST', body: form });
      setSentResult(res);
      push(`Mechanic alerted & ${res.waiting_farmers_notified} waiting farmer(s) notified in Hindi!`);
      setForm({ ...form, description: '' });
    } catch (err) {
      push(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="One-Tap Breakdown Alert"
        subtitle="Instantly alerts the mechanic AND sends Hindi delay updates to farmers waiting behind this machine"
      />

      {sentResult && (
        <Card className="p-4 bg-emerald-50 border-emerald-200 text-xs text-emerald-900">
          <strong>Breakdown logged!</strong> Mechanic notification sent and <strong>{sentResult.waiting_farmers_notified}</strong> waiting farmer(s) received Hindi WhatsApp delay updates.
        </Card>
      )}

      <Card className="p-6 max-w-xl">
        <form onSubmit={triggerAlert} className="space-y-4">
          <InputField label="Machine with Breakdown">
            <select className={inputCls} value={form.machine_id} onChange={(e) => setForm({ ...form, machine_id: e.target.value })} required>
              {machines.map((m) => (
                <option key={m.id} value={m.id}>{m.code} — {m.name} ({m.engine_hours} eng hrs)</option>
              ))}
            </select>
          </InputField>
          <InputField label="Severity">
            <select className={inputCls} value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
              <option value="critical">Critical — Machine stopped mid-field</option>
              <option value="high">High — Needs repair today</option>
              <option value="medium">Medium — Can finish current job</option>
            </select>
          </InputField>
          <InputField label="What broke? (Brief description)">
            <textarea
              rows={3}
              className={inputCls}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="e.g. Main drive belt snapped mid-field / hydraulic hose leak"
              required
            />
          </InputField>
          <Button type="submit" variant="danger" size="lg" className="w-full">
            <AlertTriangle className="w-4 h-4" /> Send Urgent Alert to Mechanic & Waiting Farmers
          </Button>
        </form>
      </Card>
    </div>
  );
}

// -------- 4. Operator Hours & Payroll --------
function OperatorPayroll() {
  const [data, setData] = useState({ stats: {}, payroll: [] });

  useEffect(() => {
    apiFetch('/api/operator/jobs').then(setData).catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader title="My Hours & Payroll" subtitle="Track completed engine hours and payouts" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Total Logged Hours" value={`${Math.round((data.stats?.total_hours || 0) * 10) / 10} hr`} icon={Clock} />
        <StatCard label="Completed Jobs" value={data.stats?.completed_jobs || 0} icon={CheckCircle2} />
        <StatCard label="Idle / Stuck Logged" value={`${Math.round((data.stats?.total_idle_hours || 0) * 10) / 10} hr`} icon={AlertTriangle} tone="amber" />
      </div>
      <Card className="p-5 space-y-3">
        <h2 className="text-base font-bold text-slate-900">Payroll History</h2>
        {data.payroll?.length === 0 ? (
          <p className="text-xs text-slate-500">No payroll slips generated yet.</p>
        ) : (
          data.payroll.map((p) => (
            <div key={p.id} className="rounded-xl bg-canvas p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-slate-900">{p.period_label}</p>
                <p className="text-xs text-slate-500">{p.logged_hours} hrs · {p.jobs_completed} jobs · {inr(p.hourly_rate)}/hr</p>
              </div>
              <div className="text-right">
                <p className="text-base font-bold text-slate-900 tabular-nums">{inr(p.gross_pay)}</p>
                <Badge status={p.status} />
                {p.paid_at && <p className="text-[11px] text-slate-400 mt-0.5">{fmtDate(p.paid_at)}</p>}
              </div>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}

export default function OperatorPortal() {
  return (
    <AppShell
      navItems={OPERATOR_NAV}
      title="Field Operator App"
      subtitle="Offline-ready mobile job logging"
      mobileBottomNav
    >
      <Routes>
        <Route index element={<OperatorJobs />} />
        <Route path="fuel" element={<OperatorFuel />} />
        <Route path="breakdown" element={<OperatorBreakdown />} />
        <Route path="payroll" element={<OperatorPayroll />} />
      </Routes>
    </AppShell>
  );
}
