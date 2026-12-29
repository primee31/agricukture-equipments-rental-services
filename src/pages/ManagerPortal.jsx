import React, { useEffect, useState, useCallback } from 'react';
import { Routes, Route } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  ClipboardList, CalendarDays, Users, Wrench, ShieldAlert, ReceiptText,
  Plus, CloudRain, Mic, PhoneMissed, QrCode, ExternalLink, CheckCircle2,
  AlertTriangle, PackageCheck, RefreshCw,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import {
  Card, PageHeader, Badge, Button, Modal, InputField, inputCls, useToast, BighaHelper, EmptyState,
} from '../components/UI';
import { BillingKhataView } from './AdminPortal';
import { apiFetch, inr, fmtDate, fmtDateTime, readFileAsDataUrl, SOURCE_LABELS } from '../lib/api';
import { useAuth } from '../context/AuthContext';

const MANAGER_NAV = [
  { to: '/manager', end: true, label: 'Bookings & Queue', labelHi: 'बुकिंग और कतार', icon: ClipboardList },
  { to: '/manager/calendar', label: 'Calendar & Rain', labelHi: 'कैलेंडर व बारिश', icon: CalendarDays },
  { to: '/manager/farmers', label: 'Farmers & Fields', labelHi: 'किसान व खेत', icon: Users },
  { to: '/manager/tools', label: 'Small Tools & QR', labelHi: 'छोटे उपकरण QR', icon: Wrench },
  { to: '/manager/maintenance', label: 'Service & Spares', labelHi: 'मरम्मत व पार्ट्स', icon: ShieldAlert },
  { to: '/manager/billing', label: '0% GST & Khata', labelHi: 'बिल व खाता', icon: ReceiptText },
];

// -------- 1. Bookings & Fair Queue Hub --------
function ManagerBookings() {
  const [bookings, setBookings] = useState([]);
  const [farmers, setFarmers] = useState([]);
  const [machines, setMachines] = useState([]);
  const [operators, setOperators] = useState([]);
  const [filter, setFilter] = useState('active');
  const [createOpen, setCreateOpen] = useState(false);
  const [dispatchBooking, setDispatchBooking] = useState(null);
  const [msgModal, setMsgModal] = useState(null);
  const { push } = useToast();

  const [form, setForm] = useState({
    farmer_id: '', field_id: '', service_category: 'tractor_rotavator',
    crop: 'wheat', source: 'phone', requested_date: new Date().toISOString().slice(0, 10),
    estimated_units: 3, voice_transcript: '', family_count: '', notes: '',
  });

  const [dispatchForm, setDispatchForm] = useState({
    machine_id: '', paired_tractor_id: '', operator_id: '',
    scheduled_start: '', scheduled_end: '', status: 'confirmed',
  });

  const load = useCallback(() => {
    apiFetch('/api/bookings').then((d) => setBookings(d.bookings || [])).catch(() => {});
    apiFetch('/api/farmers').then((d) => setFarmers(d.farmers || [])).catch(() => {});
    apiFetch('/api/machines').then((d) => setMachines(d.machines || [])).catch(() => {});
    apiFetch('/api/staff?role=operator').then((d) => setOperators(d.staff || [])).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  const selectedFarmer = farmers.find((f) => String(f.id) === String(form.farmer_id));

  const createBooking = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/bookings', { method: 'POST', body: form });
      if (res.bundled_straw_reaper) {
        push(`Booking ${res.booking.booking_code} created + Straw Reaper ${res.bundled_straw_reaper.booking_code} auto-bundled!`);
      } else {
        push(`Booking ${res.booking.booking_code} saved${form.source === 'whatsapp_voice' ? ' as draft for approval' : ' & Hindi confirmation sent'}`);
      }
      setCreateOpen(false);
      load();
    } catch (err) {
      push(err.message, 'error');
    }
  };

  const openDispatch = (b) => {
    const baseDate = b.requested_date || new Date().toISOString().slice(0, 10);
    setDispatchBooking(b);
    setDispatchForm({
      machine_id: b.machine_id ? String(b.machine_id) : '',
      paired_tractor_id: b.paired_tractor_id ? String(b.paired_tractor_id) : '',
      operator_id: b.operator_id ? String(b.operator_id) : '',
      scheduled_start: b.scheduled_start ? b.scheduled_start.slice(0, 16) : `${baseDate}T08:00`,
      scheduled_end: b.scheduled_end ? b.scheduled_end.slice(0, 16) : `${baseDate}T11:00`,
      status: b.status === 'draft' || b.status === 'pending' ? 'confirmed' : b.status,
    });
  };

  const submitDispatch = async (e) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/bookings/${dispatchBooking.id}`, {
        method: 'PATCH',
        body: {
          ...dispatchForm,
          scheduled_start: dispatchForm.scheduled_start ? new Date(dispatchForm.scheduled_start).toISOString() : null,
          scheduled_end: dispatchForm.scheduled_end ? new Date(dispatchForm.scheduled_end).toISOString() : null,
        },
      });
      push(`${dispatchBooking.booking_code} assigned & Hindi WhatsApp confirmation queued`);
      setDispatchBooking(null);
      load();
    } catch (err) {
      // Hard double-booking lock error clearly surfaced!
      push(err.message, 'error');
    }
  };

  const filtered = bookings.filter((b) => {
    if (filter === 'drafts') return b.status === 'draft' || b.status === 'pending';
    if (filter === 'completed') return b.status === 'completed';
    if (filter === 'rain') return b.rain_flagged === 1;
    return b.status !== 'completed' && b.status !== 'cancelled';
  });

  const draftCount = bookings.filter((b) => b.status === 'draft' || b.status === 'pending').length;
  const rainCount = bookings.filter((b) => b.rain_flagged === 1).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Omnichannel Bookings & Fair Queue"
        subtitle="Phone calls, missed-call callbacks, Hindi WhatsApp voice notes & Sarpanch group bookings"
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> New Booking / Voice Log
          </Button>
        }
      />

      <div className="flex items-center gap-2 flex-wrap">
        {[
          ['active', 'Active Queue'],
          ['drafts', `Drafts / Voice (${draftCount})`],
          ['rain', `Rain Flagged (${rainCount})`],
          ['completed', 'Completed'],
        ].map(([k, lbl]) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors border ${
              filter === k
                ? 'bg-brand-700 text-white border-brand-700'
                : 'bg-white text-slate-600 border-borderline hover:bg-slate-50'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState icon={ClipboardList} title="No bookings in this view" subtitle="Switch tabs or log a new phone/WhatsApp booking." />
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((b) => (
            <Card key={b.id} className={`p-4 sm:p-5 ${b.rain_flagged ? 'border-amber-300 bg-amber-50/20' : ''}`}>
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-canvas text-[11px] font-bold text-slate-700 border border-borderline">
                      #{b.queue_order}
                    </span>
                    <span className="text-sm font-bold text-slate-900">{b.booking_code}</span>
                    <Badge status={b.status} />
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {b.source === 'whatsapp_voice' && <Mic className="w-3 h-3 text-purple-600" />}
                      {b.source === 'missed_call' && <PhoneMissed className="w-3 h-3 text-orange-600" />}
                      {SOURCE_LABELS[b.source] || b.source}
                    </span>
                    {b.is_group_rate === 1 && (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-brand-50 text-brand-700">
                        Group Rate
                      </span>
                    )}
                    {b.parent_booking_id && (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                        Auto-Bundled Straw Reaper
                      </span>
                    )}
                    {b.rain_flagged === 1 && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                        <CloudRain className="w-3 h-3" /> Rain Alert
                      </span>
                    )}
                  </div>

                  <p className="text-sm font-semibold text-slate-800">
                    {b.farmer_name} <span className="font-normal text-slate-500">· {b.village_name} ({b.travel_minutes_base}m travel) · {b.field_name || `${b.estimated_units} ${b.unit_label}`}</span>
                  </p>
                  <p className="text-xs text-slate-600">
                    <strong>{b.service_label}</strong> ({b.crop}) · {b.requested_date} · Est. <strong>{inr(b.estimated_amount)}</strong> ({b.estimated_units} {b.unit_label} × {inr(b.unit_rate)})
                    {b.machine_code && <> · Machine: <strong>{b.machine_code}</strong></>}
                    {b.operator_name && <> · Op: <strong>{b.operator_name}</strong></>}
                  </p>

                  {b.voice_transcript && (
                    <div className="rounded-xl bg-purple-50 border border-purple-100 px-3 py-2 text-xs text-purple-900">
                      <span className="font-bold">Hindi Voice Transcript: </span>“{b.voice_transcript}”
                    </div>
                  )}
                </div>

                <div className="flex items-center flex-wrap gap-2 shrink-0">
                  <a
                    href={`/track/${b.tracking_token}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-borderline text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Queue Link
                  </a>
                  {b.confirmation_hindi && (
                    <Button variant="secondary" size="sm" onClick={() => setMsgModal(b)}>
                      Hindi Msg
                    </Button>
                  )}
                  {b.status !== 'completed' && (
                    <Button size="sm" onClick={() => openDispatch(b)}>
                      {b.status === 'draft' ? 'Approve & Assign' : b.machine_id ? 'Reassign / Dispatch' : 'Assign Slot'}
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* New Omnichannel Booking Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Log Booking Request" subtitle="Combine Harvester bookings automatically bundle a follow-up Straw Reaper">
        <form onSubmit={createBooking} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <InputField label="Booking Source">
              <select className={inputCls} value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>
                <option value="phone">Phone Call</option>
                <option value="missed_call">Missed-Call Callback</option>
                <option value="whatsapp_voice">WhatsApp Voice Note (Hindi)</option>
                <option value="sarpanch_group">Bulk / Sarpanch Group</option>
              </select>
            </InputField>
            <InputField label="Requested Date">
              <input type="date" className={inputCls} value={form.requested_date} onChange={(e) => setForm({ ...form, requested_date: e.target.value })} required />
            </InputField>
          </div>
          <InputField label="Farmer">
            <select
              className={inputCls}
              value={form.farmer_id}
              onChange={(e) => {
                const f = farmers.find((x) => String(x.id) === e.target.value);
                setForm({
                  ...form,
                  farmer_id: e.target.value,
                  field_id: f?.fields?.[0]?.id ? String(f.fields[0].id) : '',
                  estimated_units: f?.fields?.[0]?.area_acres || form.estimated_units,
                });
              }}
              required
            >
              <option value="">Select returning farmer...</option>
              {farmers.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} — {f.village_name} {f.is_sarpanch_group ? '(Group Rate)' : ''}
                </option>
              ))}
            </select>
          </InputField>
          {selectedFarmer?.fields?.length > 0 && (
            <InputField label="Saved Field (Stored in Acres)">
              <select
                className={inputCls}
                value={form.field_id}
                onChange={(e) => {
                  const fl = selectedFarmer.fields.find((x) => String(x.id) === e.target.value);
                  setForm({ ...form, field_id: e.target.value, estimated_units: fl?.area_acres || form.estimated_units });
                }}
              >
                {selectedFarmer.fields.map((fl) => (
                  <option key={fl.id} value={fl.id}>{fl.name} ({fl.area_acres} acres)</option>
                ))}
              </select>
            </InputField>
          )}
          <div className="grid grid-cols-3 gap-3">
            <InputField label="Equipment Service" className="col-span-2">
              <select className={inputCls} value={form.service_category} onChange={(e) => setForm({ ...form, service_category: e.target.value })}>
                <option value="tractor_rotavator">Tractor + Rotavator (₹1,000/hr)</option>
                <option value="seed_drill">Seed Drill (₹900/acre)</option>
                <option value="combine_harvester">Combine Harvester (₹2,000/acre + Auto Straw Reaper)</option>
                <option value="straw_reaper">Straw Reaper (₹800/acre)</option>
              </select>
            </InputField>
            <InputField label="Crop">
              <select className={inputCls} value={form.crop} onChange={(e) => setForm({ ...form, crop: e.target.value })}>
                <option value="wheat">Wheat</option>
                <option value="soybean">Soybean</option>
                <option value="chana">Chana</option>
              </select>
            </InputField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <InputField label={form.service_category === 'tractor_rotavator' ? 'Estimated Hours' : 'Area (Acres)'}>
              <input type="number" step="0.25" className={inputCls} value={form.estimated_units} onChange={(e) => setForm({ ...form, estimated_units: e.target.value })} required />
            </InputField>
            {form.source === 'sarpanch_group' && (
              <InputField label="Families in Group">
                <input type="number" className={inputCls} value={form.family_count} onChange={(e) => setForm({ ...form, family_count: e.target.value })} placeholder="e.g. 20" />
              </InputField>
            )}
          </div>
          {form.source === 'whatsapp_voice' && (
            <InputField label="Hindi Voice Note Transcript" hint="Will create a draft booking card for approval">
              <textarea
                rows={2}
                className={inputCls}
                value={form.voice_transcript}
                onChange={(e) => setForm({ ...form, voice_transcript: e.target.value })}
                placeholder="उदा: भैया शुक्रवार को 10 बीघा में रोटावेटर चाहिए।"
              />
            </InputField>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Create Booking</Button>
          </div>
        </form>
      </Modal>

      {/* Dispatch / Hard Double-Booking Lock Modal */}
      <Modal
        open={Boolean(dispatchBooking)}
        onClose={() => setDispatchBooking(null)}
        title={`Assign Slot — ${dispatchBooking?.booking_code}`}
        subtitle={`Hard lock prevents double-booking including ${dispatchBooking?.travel_minutes_base || 30}m village travel buffer`}
      >
        <form onSubmit={submitDispatch} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <InputField label="Primary Machine">
              <select className={inputCls} value={dispatchForm.machine_id} onChange={(e) => setDispatchForm({ ...dispatchForm, machine_id: e.target.value })} required>
                <option value="">Select machine...</option>
                {machines.map((m) => (
                  <option key={m.id} value={m.id}>{m.code} — {m.name} ({m.status})</option>
                ))}
              </select>
            </InputField>
            <InputField label="Field Operator">
              <select className={inputCls} value={dispatchForm.operator_id} onChange={(e) => setDispatchForm({ ...dispatchForm, operator_id: e.target.value })} required>
                <option value="">Select operator...</option>
                {operators.map((op) => (
                  <option key={op.id} value={op.id}>{op.name}</option>
                ))}
              </select>
            </InputField>
          </div>
          {(dispatchBooking?.service_category === 'seed_drill' || dispatchBooking?.service_category === 'straw_reaper') && (
            <InputField label="Pulling Tractor (Optional)">
              <select className={inputCls} value={dispatchForm.paired_tractor_id} onChange={(e) => setDispatchForm({ ...dispatchForm, paired_tractor_id: e.target.value })}>
                <option value="">None / default</option>
                {machines.filter((m) => m.category === 'tractor').map((t) => (
                  <option key={t.id} value={t.id}>{t.code} — {t.name}</option>
                ))}
              </select>
            </InputField>
          )}
          <div className="grid grid-cols-2 gap-3">
            <InputField label="Scheduled Start">
              <input type="datetime-local" className={inputCls} value={dispatchForm.scheduled_start} onChange={(e) => setDispatchForm({ ...dispatchForm, scheduled_start: e.target.value })} required />
            </InputField>
            <InputField label="Scheduled End">
              <input type="datetime-local" className={inputCls} value={dispatchForm.scheduled_end} onChange={(e) => setDispatchForm({ ...dispatchForm, scheduled_end: e.target.value })} required />
            </InputField>
          </div>
          <InputField label="Booking Status">
            <select className={inputCls} value={dispatchForm.status} onChange={(e) => setDispatchForm({ ...dispatchForm, status: e.target.value })}>
              <option value="confirmed">Confirmed (send Hindi WhatsApp)</option>
              <option value="dispatched">Dispatched (sent to field)</option>
              <option value="rescheduled">Rescheduled</option>
            </select>
          </InputField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setDispatchBooking(null)}>Cancel</Button>
            <Button type="submit">Lock Slot & Notify</Button>
          </div>
        </form>
      </Modal>

      {/* Hindi Confirmation Preview Modal */}
      <Modal open={Boolean(msgModal)} onClose={() => setMsgModal(null)} title={`Hindi SMS / WhatsApp — ${msgModal?.booking_code}`}>
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4">
          <pre className="whitespace-pre-wrap font-sans text-sm text-emerald-950 leading-relaxed">
            {msgModal?.confirmation_hindi}
          </pre>
        </div>
      </Modal>
    </div>
  );
}

// -------- 2. Smart Dispatch Calendar & Weather Rain Delay --------
function ManagerCalendar() {
  const [calendar, setCalendar] = useState({ machines: [], bookings: [] });
  const [villages, setVillages] = useState([]);
  const { push } = useToast();

  const load = useCallback(() => {
    apiFetch('/api/calendar').then(setCalendar).catch(() => {});
    apiFetch('/api/villages').then((d) => setVillages(d.villages || [])).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  const toggleRain = async (v) => {
    try {
      const res = await apiFetch(`/api/villages/${v.id}/rain-alert`, { method: 'POST', body: { rain_alert: !v.rain_alert } });
      push(`${v.name}: rain alert ${res.village.rain_alert ? 'ON' : 'OFF'} (${res.affected_bookings} booking(s) updated)`);
      load();
    } catch (err) {
      push(err.message, 'error');
    }
  };

  const bulkReschedule = async () => {
    try {
      const res = await apiFetch('/api/bookings/rain-reschedule', { method: 'POST', body: { add_days: 2 } });
      push(`Rescheduled ${res.rescheduled_count} rain-flagged booking(s) by +2 days & sent Hindi WhatsApp notices!`);
      load();
    } catch (err) {
      push(err.message, 'error');
    }
  };

  const flaggedCount = calendar.bookings.filter((b) => b.rain_flagged === 1).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Availability Calendar & Weather Scheduling"
        subtitle="See free machines with travel time buffers · Flag rain alerts & bulk-reschedule via WhatsApp"
        actions={
          flaggedCount > 0 && (
            <Button variant="amber" onClick={bulkReschedule}>
              <CloudRain className="w-4 h-4" /> Bulk Reschedule {flaggedCount} Rain Job(s) (+2d)
            </Button>
          )
        }
      />

      {/* Village Rain Toggle Strip */}
      <Card className="p-4">
        <p className="text-xs font-bold text-slate-700 mb-3 flex items-center gap-1.5">
          <CloudRain className="w-4 h-4 text-sky-600" /> Weather-Aware Village Alerts (Click to simulate heavy rain forecast)
        </p>
        <div className="flex flex-wrap gap-2">
          {villages.map((v) => (
            <button
              key={v.id}
              onClick={() => toggleRain(v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                v.rain_alert
                  ? 'bg-amber-100 border-amber-300 text-amber-900'
                  : 'bg-canvas border-borderline text-slate-600 hover:bg-slate-100'
              }`}
            >
              {v.rain_alert ? <CloudRain className="w-3.5 h-3.5 text-amber-700" /> : null}
              {v.name} ({v.travel_minutes_base}m)
            </button>
          ))}
        </div>
      </Card>

      {/* Machine Allocation Lanes */}
      <div className="space-y-3">
        {calendar.machines.map((m) => {
          const jobs = calendar.bookings.filter((b) => b.machine_id === m.id || b.paired_tractor_id === m.id);
          return (
            <Card key={m.id} className="p-4">
              <div className="flex flex-col md:flex-row md:items-center gap-4">
                <div className="md:w-52 shrink-0 flex items-center justify-between md:block">
                  <div>
                    <p className="text-sm font-bold text-slate-900">{m.code} <span className="font-normal text-slate-500">· {m.name}</span></p>
                    <p className="text-[11px] text-slate-500 capitalize">{m.category.replace('_', ' ')}</p>
                  </div>
                  <div className="md:mt-1.5"><Badge status={m.status} /></div>
                </div>
                <div className="flex-1 flex flex-wrap gap-2">
                  {jobs.length === 0 ? (
                    <span className="text-xs text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl font-medium">
                      Free — Ready to dispatch
                    </span>
                  ) : (
                    jobs.map((j) => (
                      <div
                        key={j.id}
                        className={`rounded-xl border px-3 py-2 text-xs min-w-[200px] ${
                          j.rain_flagged
                            ? 'bg-amber-50 border-amber-300 text-amber-900'
                            : j.status === 'completed'
                              ? 'bg-slate-50 border-slate-200 text-slate-500'
                              : 'bg-brand-50 border-brand-200 text-brand-900'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-bold">
                          <span>{j.booking_code} · {j.village_name}</span>
                          <span className="text-[10px] uppercase">{j.status}</span>
                        </div>
                        <p className="mt-0.5">{j.farmer_name} · {j.operator_name || 'No op'}</p>
                        <p className="text-[11px] opacity-80 mt-0.5">
                          {j.scheduled_start ? fmtDateTime(j.scheduled_start) : j.requested_date} (+{j.travel_buffer_mins}m travel)
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

// -------- 3. Farmer CRM & Fields (with Bigha-to-Acre Converter) --------
function ManagerFarmers() {
  const { bighaFactor } = useAuth();
  const [farmers, setFarmers] = useState([]);
  const [villages, setVillages] = useState([]);
  const [q, setQ] = useState('');
  const [farmerModal, setFarmerModal] = useState(false);
  const [fieldModal, setFieldModal] = useState(null);
  const [fForm, setFForm] = useState({ name: '', phone: '', village_id: '', is_sarpanch_group: false, group_name: '' });
  const [flForm, setFlForm] = useState({ name: '', input_value: '', input_unit: 'bigha', soil_type: 'black_cotton' });
  const { push } = useToast();

  const load = useCallback(() => {
    apiFetch(`/api/farmers?q=${encodeURIComponent(q)}`).then((d) => setFarmers(d.farmers || [])).catch(() => {});
    apiFetch('/api/villages').then((d) => {
      setVillages(d.villages || []);
      if (d.villages?.[0]) setFForm((f) => ({ ...f, village_id: f.village_id || String(d.villages[0].id) }));
    }).catch(() => {});
  }, [q]);

  useEffect(() => { load(); }, [load]);

  const addFarmer = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/farmers', { method: 'POST', body: fForm });
      push('Farmer profile saved');
      setFarmerModal(false);
      load();
    } catch (err) { push(err.message, 'error'); }
  };

  const addField = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/fields', {
        method: 'POST',
        body: { ...flForm, farmer_id: fieldModal.id, village_id: fieldModal.village_id },
      });
      push(`Saved once as ${res.field.area_acres} acres!`);
      setFieldModal(null);
      setFlForm({ name: '', input_value: '', input_unit: 'bigha', soil_type: 'black_cotton' });
      load();
    } catch (err) { push(err.message, 'error'); }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Farmer CRM & Saved Fields"
        subtitle={`Each field is saved once in acres (Indore default: 1 Bigha = ${bighaFactor} Acre)`}
        actions={
          <>
            <input
              className={`${inputCls} w-56`}
              placeholder="Search farmer, phone, village..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Button onClick={() => setFarmerModal(true)}><Plus className="w-4 h-4" /> Add Farmer</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {farmers.map((f) => (
          <Card key={f.id} className="p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-base font-bold text-slate-900">{f.name}</p>
                <p className="text-xs text-slate-500">{f.phone} · {f.village_name} ({f.village_name_hi})</p>
                {f.is_sarpanch_group === 1 && (
                  <span className="inline-block mt-1 text-[11px] font-semibold bg-brand-50 text-brand-700 px-2 py-0.5 rounded-full">
                    {f.group_name || 'Sarpanch Group'} · Contract Rate
                  </span>
                )}
              </div>
              <div className="text-right">
                <p className="text-[11px] text-slate-500">Khata Due</p>
                <p className={`text-sm font-bold tabular-nums ${f.outstanding_due > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                  {inr(f.outstanding_due)}
                </p>
              </div>
            </div>
            <div className="space-y-1.5 pt-2 border-t border-borderline">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Saved Fields ({f.fields?.length || 0})</span>
                <button
                  onClick={() => setFieldModal(f)}
                  className="text-xs font-semibold text-brand-700 hover:underline"
                >
                  + Add Field
                </button>
              </div>
              {(f.fields || []).map((fl) => (
                <div key={fl.id} className="text-xs bg-canvas rounded-lg px-3 py-2 flex items-center justify-between">
                  <span className="font-medium text-slate-800">{fl.name} <span className="text-slate-400">({fl.soil_type.replace('_', ' ')})</span></span>
                  <span className="font-bold text-brand-800 tabular-nums">
                    {fl.area_acres} ac {fl.original_input_unit === 'bigha' ? `(${fl.original_input_value} bigha)` : ''}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>

      <Modal open={farmerModal} onClose={() => setFarmerModal(false)} title="Add Farmer Profile">
        <form onSubmit={addFarmer} className="space-y-3.5">
          <InputField label="Farmer Name"><input className={inputCls} value={fForm.name} onChange={(e) => setFForm({ ...fForm, name: e.target.value })} required /></InputField>
          <div className="grid grid-cols-2 gap-3">
            <InputField label="Phone"><input className={inputCls} value={fForm.phone} onChange={(e) => setFForm({ ...fForm, phone: e.target.value })} required /></InputField>
            <InputField label="Village">
              <select className={inputCls} value={fForm.village_id} onChange={(e) => setFForm({ ...fForm, village_id: e.target.value })}>
                {villages.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </InputField>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={fForm.is_sarpanch_group} onChange={(e) => setFForm({ ...fForm, is_sarpanch_group: e.target.checked })} />
            Sarpanch / Farmer Group (enables automatic contract discount)
          </label>
          {fForm.is_sarpanch_group && (
            <InputField label="Group Name"><input className={inputCls} value={fForm.group_name} onChange={(e) => setFForm({ ...fForm, group_name: e.target.value })} /></InputField>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setFarmerModal(false)}>Cancel</Button>
            <Button type="submit">Save Farmer</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(fieldModal)} onClose={() => setFieldModal(null)} title={`Save Field — ${fieldModal?.name}`} subtitle="Converted automatically to acres so farmer never repeats it">
        <form onSubmit={addField} className="space-y-3.5">
          <InputField label="Field Name"><input className={inputCls} value={flForm.name} onChange={(e) => setFlForm({ ...flForm, name: e.target.value })} placeholder="e.g. Nala Wala Khet" required /></InputField>
          <div className="grid grid-cols-2 gap-3">
            <InputField label="Size Value"><input type="number" step="0.1" className={inputCls} value={flForm.input_value} onChange={(e) => setFlForm({ ...flForm, input_value: e.target.value })} required /></InputField>
            <InputField label="Unit">
              <select className={inputCls} value={flForm.input_unit} onChange={(e) => setFlForm({ ...flForm, input_unit: e.target.value })}>
                <option value="bigha">Bigha (local)</option>
                <option value="acre">Acre</option>
              </select>
            </InputField>
          </div>
          {flForm.input_unit === 'bigha' && <BighaHelper factor={bighaFactor} bighaValue={flForm.input_value} />}
          <InputField label="Soil Type">
            <select className={inputCls} value={flForm.soil_type} onChange={(e) => setFlForm({ ...flForm, soil_type: e.target.value })}>
              <option value="black_cotton">Black Cotton Soil (काली मिट्टी)</option>
              <option value="loamy">Loamy</option>
              <option value="clay">Clay</option>
            </select>
          </InputField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setFieldModal(null)}>Cancel</Button>
            <Button type="submit">Save in Acres</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// -------- 4. Small Tool Store, QR Codes & Automated ₹1,000 Deposit --------
function ManagerTools() {
  const [data, setData] = useState({ tools: [], rentals: [] });
  const [farmers, setFarmers] = useState([]);
  const [qrInput, setQrInput] = useState('');
  const [qrModal, setQrModal] = useState(null);
  const [checkoutTool, setCheckoutTool] = useState(null);
  const [checkinRental, setCheckinRental] = useState(null);
  const [depositSummary, setDepositSummary] = useState(null);
  const { push } = useToast();

  const [outForm, setOutForm] = useState({ farmer_id: '', due_date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10), checkout_condition: 'good', checkout_photo_data_url: null });
  const [inForm, setInForm] = useState({ return_condition: 'good', damage_fee: 0, damage_notes: '', return_photo_data_url: null });

  const load = useCallback(() => {
    apiFetch('/api/tools').then(setData).catch(() => {});
    apiFetch('/api/farmers').then((d) => setFarmers(d.farmers || [])).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  const lookupQr = async (e) => {
    e.preventDefault();
    if (!qrInput.trim()) return;
    try {
      const res = await apiFetch(`/api/tools/qr/${encodeURIComponent(qrInput.trim())}`);
      if (res.tool.status === 'available') {
        setCheckoutTool(res.tool);
      } else if (res.tool.active_rental_id) {
        const rental = data.rentals.find((r) => r.id === res.tool.active_rental_id) || res.tool;
        setCheckinRental(rental);
      } else {
        push(`Tool ${res.tool.code} status: ${res.tool.status}`, 'info');
      }
      setQrInput('');
    } catch (err) {
      push(err.message, 'error');
    }
  };

  const doCheckout = async (e) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/tools/${checkoutTool.id}/checkout`, { method: 'POST', body: outForm });
      push(`${checkoutTool.code} checked out with ₹1,000 security deposit`);
      setCheckoutTool(null);
      load();
    } catch (err) { push(err.message, 'error'); }
  };

  const doCheckin = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch(`/api/tools/rentals/${checkinRental.id || checkinRental.active_rental_id}/checkin`, {
        method: 'POST',
        body: inForm,
      });
      setDepositSummary(res.summary);
      setCheckinRental(null);
      setInForm({ return_condition: 'good', damage_fee: 0, damage_notes: '', return_photo_data_url: null });
      load();
    } catch (err) { push(err.message, 'error'); }
  };

  const overdueCount = data.rentals.filter((r) => r.status === 'overdue').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Small Tools Store & Deposit Automation"
        subtitle={`Battery sprayers & water pumps · ₹300/day + ₹1,000 refundable deposit · ${overdueCount} overdue`}
        actions={
          <form onSubmit={lookupQr} className="flex items-center gap-2">
            <input
              className={`${inputCls} w-48`}
              placeholder="Scan QR / ID (e.g. SP-001)"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
            />
            <Button type="submit" size="sm"><QrCode className="w-4 h-4" /> Lookup</Button>
          </form>
        }
      />

      {depositSummary && (
        <Card className="p-5 bg-emerald-50 border-emerald-200">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-emerald-900">Automated ₹1,000 Deposit Settlement — {depositSummary.rental_code}</p>
              <p className="text-xs text-emerald-800 mt-1">
                Deposit Collected: <strong>{inr(depositSummary.deposit_collected)}</strong> ·
                Late Fee ({depositSummary.days_late}d): <strong>{inr(depositSummary.late_fee)}</strong> ·
                Damage Fee: <strong>{inr(depositSummary.damage_fee)}</strong> ·
                Exact Refund: <strong className="text-base">{inr(depositSummary.deposit_refunded)}</strong>
                {depositSummary.extra_balance_owed > 0 && (
                  <> · <span className="text-red-700 font-bold">Balance Billed to Khata: {inr(depositSummary.extra_balance_owed)}</span></>
                )}
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setDepositSummary(null)}>Dismiss</Button>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {data.tools.map((t) => (
          <Card key={t.id} className={`p-4 space-y-3 ${t.rental_status === 'overdue' ? 'border-red-300 bg-red-50/30' : ''}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-brand-700">{t.code} · {t.type === 'battery_sprayer' ? 'Sprayer' : 'Water Pump'}</p>
                <p className="text-sm font-bold text-slate-900">{t.name}</p>
              </div>
              <Badge status={t.rental_status === 'overdue' ? 'overdue' : t.status} />
            </div>

            {t.holder_name ? (
              <div className="text-xs bg-white/80 rounded-xl border border-borderline p-2.5 space-y-0.5">
                <p className="font-semibold text-slate-900">Held by: {t.holder_name} ({t.holder_village})</p>
                <p className="text-slate-500">Due: {fmtDate(t.due_date)} {t.days_late > 0 && <strong className="text-red-700">({t.days_late}d overdue · {inr(t.late_fee)} late fee)</strong>}</p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Condition: <span className="capitalize font-semibold">{t.condition_status}</span> · {inr(t.daily_rate)}/day</p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <Button variant="secondary" size="sm" onClick={() => setQrModal(t)}>
                <QrCode className="w-3.5 h-3.5" /> QR Sticker
              </Button>
              {t.status === 'available' && (
                <Button size="sm" className="flex-1" onClick={() => setCheckoutTool(t)}>Check Out</Button>
              )}
              {t.active_rental_id && (
                <Button
                  size="sm"
                  variant={t.rental_status === 'overdue' ? 'danger' : 'amber'}
                  className="flex-1"
                  onClick={() => setCheckinRental(data.rentals.find((r) => r.id === t.active_rental_id))}
                >
                  Check In & Refund
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>

      {/* QR Code Sticker Modal */}
      <Modal open={Boolean(qrModal)} onClose={() => setQrModal(null)} title={`Waterproof QR Sticker — ${qrModal?.code}`} subtitle={qrModal?.name} width="max-w-sm">
        <div className="flex flex-col items-center gap-4 py-4">
          <div className="p-4 rounded-2xl bg-white border-2 border-brand-700">
            <QRCodeSVG value={qrModal?.qr_token || ''} size={180} />
          </div>
          <p className="text-sm font-mono font-bold text-slate-800">{qrModal?.qr_token}</p>
          <p className="text-xs text-slate-500 text-center">Print and attach to sprayer/pump body for 2-second scan check-in/check-out.</p>
          <Button variant="secondary" onClick={() => window.print()} className="no-print">Print QR Label</Button>
        </div>
      </Modal>

      {/* Check-Out Modal */}
      <Modal open={Boolean(checkoutTool)} onClose={() => setCheckoutTool(null)} title={`Check Out — ${checkoutTool?.code}`} subtitle="Collects ₹1,000 refundable security deposit">
        <form onSubmit={doCheckout} className="space-y-3.5">
          <InputField label="Farmer">
            <select className={inputCls} value={outForm.farmer_id} onChange={(e) => setOutForm({ ...outForm, farmer_id: e.target.value })} required>
              <option value="">Select farmer...</option>
              {farmers.map((f) => <option key={f.id} value={f.id}>{f.name} — {f.village_name}</option>)}
            </select>
          </InputField>
          <div className="grid grid-cols-2 gap-3">
            <InputField label="Return Due Date">
              <input type="date" className={inputCls} value={outForm.due_date} onChange={(e) => setOutForm({ ...outForm, due_date: e.target.value })} required />
            </InputField>
            <InputField label="Condition at Out">
              <select className={inputCls} value={outForm.checkout_condition} onChange={(e) => setOutForm({ ...outForm, checkout_condition: e.target.value })}>
                <option value="good">Good</option>
                <option value="minor_wear">Minor Wear</option>
              </select>
            </InputField>
          </div>
          <InputField label="Condition Photo (Optional)">
            <input type="file" accept="image/*" className="text-xs" onChange={async (e) => setOutForm({ ...outForm, checkout_photo_data_url: await readFileAsDataUrl(e.target.files?.[0]) })} />
          </InputField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCheckoutTool(null)}>Cancel</Button>
            <Button type="submit">Confirm Check-Out (₹1,000 Deposit)</Button>
          </div>
        </form>
      </Modal>

      {/* Check-In Modal with Live ₹1,000 Deposit Preview */}
      <Modal open={Boolean(checkinRental)} onClose={() => setCheckinRental(null)} title={`Check In — ${checkinRental?.tool_code}`} subtitle={`Auto-deducts late fees & damage from ₹${checkinRental?.deposit_collected || 1000} deposit`}>
        {checkinRental && (
          <form onSubmit={doCheckin} className="space-y-3.5">
            <div className="rounded-xl bg-canvas p-3 text-xs space-y-1">
              <p>Farmer: <strong>{checkinRental.farmer_name}</strong> · Due: <strong>{fmtDate(checkinRental.due_date)}</strong></p>
              <p>Days Late: <strong className={checkinRental.days_late > 0 ? 'text-red-700' : ''}>{checkinRental.days_late || 0} day(s)</strong> · Auto Late Fee: <strong>{inr(checkinRental.late_fee || 0)}</strong></p>
              <p className="pt-1 border-t border-borderline text-sm font-bold text-emerald-800">
                Est. Deposit Refund: {inr(Math.max(0, (checkinRental.deposit_collected || 1000) - (checkinRental.late_fee || 0) - (Number(inForm.damage_fee) || 0)))}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <InputField label="Return Condition">
                <select className={inputCls} value={inForm.return_condition} onChange={(e) => setInForm({ ...inForm, return_condition: e.target.value })}>
                  <option value="good">Good</option>
                  <option value="minor_wear">Minor Wear</option>
                  <option value="damaged">Damaged</option>
                </select>
              </InputField>
              <InputField label="Damage Charge (₹)">
                <input type="number" className={inputCls} value={inForm.damage_fee} onChange={(e) => setInForm({ ...inForm, damage_fee: e.target.value })} />
              </InputField>
            </div>
            <InputField label="Damage / Return Notes">
              <input className={inputCls} value={inForm.damage_notes} onChange={(e) => setInForm({ ...inForm, damage_notes: e.target.value })} placeholder="e.g. Cracked tank / nozzle broken" />
            </InputField>
            <InputField label="Return Condition Photo">
              <input type="file" accept="image/*" className="text-xs" onChange={async (e) => setInForm({ ...inForm, return_photo_data_url: await readFileAsDataUrl(e.target.files?.[0]) })} />
            </InputField>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setCheckinRental(null)}>Cancel</Button>
              <Button type="submit">Complete Return & Settle Deposit</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// -------- 5. Maintenance & Spare Parts --------
function ManagerMaintenance() {
  const [data, setData] = useState({ maintenance_logs: [], spare_parts: [], due_machines: [] });
  const { push } = useToast();

  const load = useCallback(() => {
    apiFetch('/api/maintenance').then(setData).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  const resolveLog = async (id) => {
    await apiFetch(`/api/maintenance/${id}`, { method: 'PATCH', body: { status: 'resolved' } });
    push('Maintenance resolved — machine returned to Available');
    load();
  };

  const restockPart = async (part) => {
    await apiFetch(`/api/spare-parts/${part.id}`, { method: 'PATCH', body: { quantity: part.quantity + 5 } });
    push(`Restocked +5 units of ${part.name}`);
    load();
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Preventive Maintenance, Breakdowns & Spares" subtitle="Triggered by engine hours — not calendar dates" />

      <div className="space-y-3">
        {data.maintenance_logs.map((ml) => (
          <Card key={ml.id} className={`p-5 ${ml.type === 'breakdown' && ml.status !== 'resolved' ? 'border-red-300 bg-red-50/30' : ''}`}>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  {ml.type === 'breakdown' && <AlertTriangle className="w-4 h-4 text-red-600" />}
                  <span className="text-sm font-bold text-slate-900">{ml.machine_code} — {ml.machine_name}</span>
                  <Badge status={ml.status} />
                  <Badge status={ml.severity} />
                </div>
                <p className="text-xs text-slate-700">{ml.description}</p>
                <p className="text-[11px] text-slate-500">
                  Logged at <strong>{ml.engine_hours_at_event} engine hrs</strong> · Parts {inr(ml.parts_cost)} + Labor {inr(ml.labor_cost)}
                </p>
              </div>
              {ml.status !== 'resolved' && (
                <Button size="sm" onClick={() => resolveLog(ml.id)}>
                  <CheckCircle2 className="w-3.5 h-3.5" /> Mark Resolved
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>

      <Card className="p-5">
        <h2 className="text-base font-bold text-slate-900 mb-3 flex items-center gap-2">
          <PackageCheck className="w-4 h-4 text-brand-700" /> Spare Parts Inventory & Low-Stock Alerts
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.spare_parts.map((sp) => (
            <div key={sp.id} className={`rounded-xl border p-3.5 flex items-center justify-between gap-2 ${sp.low_stock ? 'border-red-200 bg-red-50/50' : 'border-borderline bg-canvas/50'}`}>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">{sp.name}</p>
                <p className="text-[11px] text-slate-500">{sp.sku} · Min {sp.min_threshold} · {inr(sp.unit_cost)}/ea</p>
                <p className={`text-xs font-bold mt-1 ${sp.low_stock ? 'text-red-700' : 'text-emerald-700'}`}>
                  Stock: {sp.quantity} {sp.low_stock ? '(Low Stock!)' : ''}
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => restockPart(sp)}>
                <RefreshCw className="w-3 h-3" /> +5
              </Button>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export default function ManagerPortal() {
  return (
    <AppShell navItems={MANAGER_NAV} title="Operations Manager Hub" subtitle="Dispatch, Queue, Tools & Maintenance">
      <Routes>
        <Route index element={<ManagerBookings />} />
        <Route path="calendar" element={<ManagerCalendar />} />
        <Route path="farmers" element={<ManagerFarmers />} />
        <Route path="tools" element={<ManagerTools />} />
        <Route path="maintenance" element={<ManagerMaintenance />} />
        <Route path="billing" element={<BillingKhataView />} />
      </Routes>
    </AppShell>
  );
}
