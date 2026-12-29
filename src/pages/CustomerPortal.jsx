import React, { useEffect, useState, useCallback } from 'react';
import { Routes, Route } from 'react-router-dom';
import {
  Tractor, MapPin, Wrench, ReceiptText, MessageSquare,
  Plus, ExternalLink, CheckCircle2, CloudRain, Sparkles,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import {
  Card, PageHeader, StatCard, Badge, Button, Modal, InputField, inputCls,
  useToast, BighaHelper, EmptyState,
} from '../components/UI';
import { apiFetch, inr, fmtDate, fmtDateTime } from '../lib/api';
import { useAuth } from '../context/AuthContext';

const CUSTOMER_NAV = [
  { to: '/customer', end: true, label: 'My Bookings', shortLabel: 'Bookings', labelHi: 'मेरी बुकिंग', icon: Tractor },
  { to: '/customer/fields', label: 'Saved Fields', shortLabel: 'Fields', labelHi: 'मेरे खेत', icon: MapPin },
  { to: '/customer/tools', label: 'Small Tools', shortLabel: 'Tools', labelHi: 'छोटे उपकरण', icon: Wrench },
  { to: '/customer/bills', label: '0% GST Bills', shortLabel: 'Bills', labelHi: 'बिल व खाता', icon: ReceiptText },
  { to: '/customer/messages', label: 'Hindi Updates', shortLabel: 'Updates', labelHi: 'संदेश', icon: MessageSquare },
];

// -------- 1. Farmer Bookings & New Request --------
function CustomerBookings() {
  const { user, lang } = useAuth();
  const [bookings, setBookings] = useState([]);
  const [fields, setFields] = useState([]);
  const [open, setOpen] = useState(false);
  const { push } = useToast();

  const [form, setForm] = useState({
    field_id: '',
    service_category: 'tractor_rotavator',
    crop: 'wheat',
    requested_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    estimated_units: 3,
    notes: '',
  });

  const load = useCallback(() => {
    apiFetch('/api/bookings').then((d) => setBookings(d.bookings || [])).catch(() => {});
    apiFetch('/api/fields').then((d) => {
      const list = d.fields || [];
      setFields(list);
      if (list[0]) {
        setForm((f) => ({
          ...f,
          field_id: f.field_id || String(list[0].id),
          estimated_units: f.field_id ? f.estimated_units : list[0].area_acres,
        }));
      }
    }).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  const submitBooking = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/bookings', { method: 'POST', body: form });
      if (res.bundled_straw_reaper) {
        push(`Booked ${res.booking.booking_code} + Straw Reaper ${res.bundled_straw_reaper.booking_code} auto-bundled (saves from stubble burning fines)!`);
      } else {
        push(`Booking ${res.booking.booking_code} confirmed! Check Hindi WhatsApp message.`);
      }
      setOpen(false);
      load();
    } catch (err) {
      push(err.message, 'error');
    }
  };

  const activeCount = bookings.filter((b) => b.status !== 'completed' && b.status !== 'cancelled').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={lang === 'hi' ? `नमस्ते, ${user?.name}` : `Welcome, ${user?.name}`}
        subtitle={lang === 'hi' ? 'मशीन बुक करें और लाइव कतार देखें · कृषि किराया 0% GST मुक्त' : 'Book equipment in 2 clicks & track your live queue position · 0% GST exempt'}
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="w-4 h-4" /> {lang === 'hi' ? 'नई मशीन बुक करें' : 'Book Equipment'}
          </Button>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard label={lang === 'hi' ? 'सक्रिय बुकिंग' : 'Active Bookings'} value={activeCount} icon={Tractor} />
        <StatCard label={lang === 'hi' ? 'सहेजे गए खेत' : 'Saved Fields'} value={fields.length} icon={MapPin} />
        <StatCard label={lang === 'hi' ? 'GST दर' : 'Agri Hire GST'} value="0%" hint="Exempt" icon={CheckCircle2} />
      </div>

      {bookings.length === 0 ? (
        <Card>
          <EmptyState
            icon={Tractor}
            title="No bookings yet"
            subtitle="Book a Tractor + Rotavator, Seed Drill, or Combine Harvester using your saved field."
            action={<Button onClick={() => setOpen(true)}>Book Your First Machine</Button>}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {bookings.map((b) => (
            <Card key={b.id} className={`p-5 ${b.rain_flagged ? 'border-amber-300 bg-amber-50/20' : ''}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900">{b.booking_code}</span>
                    <Badge status={b.status} />
                    <span className="text-[11px] font-semibold bg-canvas px-2 py-0.5 rounded-full text-slate-700 border border-borderline">
                      Queue #{b.queue_order}
                    </span>
                    {b.parent_booking_id && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full">
                        <Sparkles className="w-3 h-3" /> Auto-Bundled Straw Reaper
                      </span>
                    )}
                    {b.rain_flagged === 1 && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                        <CloudRain className="w-3 h-3" /> Rain Alert
                      </span>
                    )}
                  </div>
                  <p className="text-base font-bold text-slate-900">{lang === 'hi' ? b.service_label_hi : b.service_label}</p>
                  <p className="text-xs text-slate-600">
                    {b.field_name || 'Saved field'} ({b.area_acres || b.estimated_units} ac) · {b.requested_date} · Est. <strong>{inr(b.estimated_amount)}</strong>
                    {b.machine_code && <> · Machine: <strong>{b.machine_code}</strong></>}
                  </p>
                </div>
                <a
                  href={`/track/${b.tracking_token}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-50 text-brand-800 hover:bg-brand-100 text-xs font-semibold shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> {lang === 'hi' ? 'लाइव कतार' : 'Live Queue ETA'}
                </a>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={lang === 'hi' ? 'मशीन किराए पर बुक करें' : 'Book Equipment'}
        subtitle="Combine Harvester automatically bundles a Straw Reaper next day (prevents stubble-burning fines)"
      >
        <form onSubmit={submitBooking} className="space-y-4">
          <InputField label={lang === 'hi' ? 'खेत चुनें' : 'Select Saved Field'}>
            {fields.length > 0 ? (
              <select
                className={inputCls}
                value={form.field_id}
                onChange={(e) => {
                  const fl = fields.find((x) => String(x.id) === e.target.value);
                  setForm({ ...form, field_id: e.target.value, estimated_units: fl?.area_acres || form.estimated_units });
                }}
              >
                {fields.map((fl) => (
                  <option key={fl.id} value={fl.id}>{fl.name} — {fl.area_acres} acres</option>
                ))}
              </select>
            ) : (
              <p className="text-xs text-amber-700 bg-amber-50 p-2.5 rounded-xl">No saved field yet — you can still enter size below or save a field in the Fields tab.</p>
            )}
          </InputField>

          <InputField label={lang === 'hi' ? 'मशीन / सेवा' : 'Equipment Service'}>
            <select className={inputCls} value={form.service_category} onChange={(e) => setForm({ ...form, service_category: e.target.value })}>
              <option value="tractor_rotavator">Tractor + Rotavator — ₹1,000 / hour (diesel & op incl.)</option>
              <option value="seed_drill">Seed Drill — ₹900 / acre</option>
              <option value="combine_harvester">Combine Harvester — ₹2,000 / acre (+ Auto Straw Reaper)</option>
              <option value="straw_reaper">Straw Reaper — ₹800 / acre</option>
            </select>
          </InputField>

          {form.service_category === 'combine_harvester' && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900">
              <strong>Auto-Bundle Included:</strong> A Straw Reaper follow-up booking will be scheduled automatically for the next day to protect your Kisan Samman Nidhi & MSP eligibility.
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <InputField label="Date" className="col-span-2">
              <input type="date" className={inputCls} value={form.requested_date} onChange={(e) => setForm({ ...form, requested_date: e.target.value })} required />
            </InputField>
            <InputField label="Crop">
              <select className={inputCls} value={form.crop} onChange={(e) => setForm({ ...form, crop: e.target.value })}>
                <option value="wheat">Wheat</option>
                <option value="soybean">Soybean</option>
                <option value="chana">Chana</option>
              </select>
            </InputField>
          </div>

          <InputField label={form.service_category === 'tractor_rotavator' ? 'Estimated Hours' : 'Area (Acres)'}>
            <input type="number" step="0.25" className={inputCls} value={form.estimated_units} onChange={(e) => setForm({ ...form, estimated_units: e.target.value })} required />
          </InputField>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Confirm Booking</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// -------- 2. Saved Fields with Bigha-to-Acre Converter --------
function CustomerFields() {
  const { bighaFactor } = useAuth();
  const [fields, setFields] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', input_value: '', input_unit: 'bigha', soil_type: 'black_cotton' });
  const { push } = useToast();

  const load = useCallback(() => {
    apiFetch('/api/fields').then((d) => setFields(d.fields || [])).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  const addField = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/fields', { method: 'POST', body: form });
      push(`Field saved once as ${res.field.area_acres} acres!`);
      setOpen(false);
      setForm({ name: '', input_value: '', input_unit: 'bigha', soil_type: 'black_cotton' });
      load();
    } catch (err) {
      push(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Saved Fields"
        subtitle={`Save each field once in acres (1 Indore Bigha = ${bighaFactor} Acre) so you never have to repeat it`}
        actions={<Button onClick={() => setOpen(true)}><Plus className="w-4 h-4" /> Add Field</Button>}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {fields.map((fl) => (
          <Card key={fl.id} className="p-5 flex items-center justify-between gap-3">
            <div>
              <p className="text-base font-bold text-slate-900">{fl.name}</p>
              <p className="text-xs text-slate-500 capitalize">{fl.village_name} · {fl.soil_type.replace('_', ' ')} soil</p>
            </div>
            <div className="text-right">
              <p className="text-lg font-extrabold text-brand-800 tabular-nums">{fl.area_acres} ac</p>
              {fl.original_input_unit === 'bigha' && (
                <p className="text-[11px] text-slate-500">from {fl.original_input_value} bigha</p>
              )}
            </div>
          </Card>
        ))}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Save a Field">
        <form onSubmit={addField} className="space-y-4">
          <InputField label="Field Name">
            <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Nala Wala Khet" required />
          </InputField>
          <div className="grid grid-cols-2 gap-3">
            <InputField label="Size">
              <input type="number" step="0.1" className={inputCls} value={form.input_value} onChange={(e) => setForm({ ...form, input_value: e.target.value })} required />
            </InputField>
            <InputField label="Unit">
              <select className={inputCls} value={form.input_unit} onChange={(e) => setForm({ ...form, input_unit: e.target.value })}>
                <option value="bigha">Bigha (Local)</option>
                <option value="acre">Acre</option>
              </select>
            </InputField>
          </div>
          {form.input_unit === 'bigha' && <BighaHelper factor={bighaFactor} bighaValue={form.input_value} />}
          <InputField label="Soil Type">
            <select className={inputCls} value={form.soil_type} onChange={(e) => setForm({ ...form, soil_type: e.target.value })}>
              <option value="black_cotton">Black Cotton Soil</option>
              <option value="loamy">Loamy</option>
              <option value="clay">Clay</option>
            </select>
          </InputField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Save in Acres</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// -------- 3. Small Tools Catalog & My Rentals --------
function CustomerTools() {
  const [data, setData] = useState({ tools: [], rentals: [] });
  const { push } = useToast();

  useEffect(() => {
    apiFetch('/api/tools').then(setData).catch(() => {});
  }, []);

  const requestTool = async (tool) => {
    try {
      const res = await apiFetch('/api/tools/request', {
        method: 'POST',
        body: { tool_id: tool.id, due_date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10) },
      });
      push(res.message);
    } catch (err) {
      push(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Small Tools (Sprayers & Water Pumps)" subtitle="₹300 / day with ₹1,000 refundable security deposit" />

      {data.rentals.length > 0 && (
        <Card className="p-5 space-y-2.5">
          <h2 className="text-sm font-bold text-slate-900">My Active & Past Tool Rentals</h2>
          {data.rentals.map((r) => (
            <div key={r.id} className="rounded-xl bg-canvas p-3 flex items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-bold text-slate-900">{r.tool_name} ({r.rental_code})</p>
                <p className="text-slate-500">Out: {fmtDate(r.checkout_date)} · Due: {fmtDate(r.due_date)} · Deposit: {inr(r.deposit_collected)}</p>
              </div>
              <Badge status={r.status} />
            </div>
          ))}
        </Card>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {data.tools.filter((t) => t.status === 'available').map((t) => (
          <Card key={t.id} className="p-4 flex flex-col justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-brand-700">{t.code}</p>
              <p className="text-sm font-bold text-slate-900">{t.name}</p>
              <p className="text-xs text-slate-500 mt-1">{inr(t.daily_rate)}/day · {inr(t.deposit_amount)} refundable deposit</p>
            </div>
            <Button size="sm" onClick={() => requestTool(t)}>Request Pickup</Button>
          </Card>
        ))}
      </div>
    </div>
  );
}

// -------- 4. Farmer 0% GST Bills & Pay Now --------
function CustomerBills() {
  const [invoices, setInvoices] = useState([]);
  const [payInv, setPayInv] = useState(null);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('upi');
  const { push } = useToast();

  const load = useCallback(() => {
    apiFetch('/api/invoices').then((d) => setInvoices(d.invoices || [])).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  const payNow = async (e) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/invoices/${payInv.id}/payments`, { method: 'POST', body: { amount, mode } });
      push('Payment recorded! Thank you.');
      setPayInv(null);
      load();
    } catch (err) {
      push(err.message, 'error');
    }
  };

  const totalDue = invoices.reduce((s, i) => s + Number(i.due_amount || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Consolidated Bills (0% GST)"
        subtitle={`Total Khata Balance Due: ${inr(totalDue)} · Payable after crop mandi sale`}
      />

      <div className="space-y-3">
        {invoices.map((inv) => (
          <Card key={inv.id} className="p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-slate-900">{inv.invoice_no}</span>
                  <Badge status={inv.status} />
                  <span className="text-[11px] font-semibold bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full">0% GST</span>
                </div>
                <p className="text-xs text-slate-500 mt-1">{inv.season_label} · Mandi Due Date: <strong>{fmtDate(inv.due_date)}</strong></p>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className="text-[11px] text-slate-500">Balance Due</p>
                  <p className={`text-lg font-extrabold tabular-nums ${inv.due_amount > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                    {inr(inv.due_amount)}
                  </p>
                </div>
                {inv.due_amount > 0 && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setPayInv(inv);
                      setAmount(String(inv.due_amount));
                    }}
                  >
                    Pay UPI / Cash
                  </Button>
                )}
              </div>
            </div>
            <div className="pt-3 border-t border-borderline space-y-1">
              {(inv.items || []).map((it) => (
                <div key={it.id} className="flex items-center justify-between text-xs text-slate-600">
                  <span>{it.description} ({it.quantity} {it.unit})</span>
                  <span className="font-semibold text-slate-900 tabular-nums">{inr(it.amount)}</span>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>

      <Modal open={Boolean(payInv)} onClose={() => setPayInv(null)} title={`Pay ${payInv?.invoice_no}`}>
        <form onSubmit={payNow} className="space-y-4">
          <InputField label="Payment Amount (₹)">
            <input type="number" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </InputField>
          <InputField label="Mode">
            <select className={inputCls} value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="upi">UPI (PhonePe / Google Pay / BHIM)</option>
              <option value="cash">Cash</option>
            </select>
          </InputField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPayInv(null)}>Cancel</Button>
            <Button type="submit">Confirm Payment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// -------- 5. Hindi WhatsApp & SMS Updates --------
function CustomerMessages() {
  const [notes, setNotes] = useState([]);
  useEffect(() => {
    apiFetch('/api/notifications').then((d) => setNotes(d.notifications || [])).catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader title="Hindi WhatsApp & SMS Updates" subtitle="Booking confirmations, queue delays & khata reminders" />
      <div className="space-y-3">
        {notes.length === 0 ? (
          <Card><EmptyState icon={MessageSquare} title="No messages yet" subtitle="Your booking confirmations will appear here in Hindi." /></Card>
        ) : (
          notes.map((n) => (
            <Card key={n.id} className="p-4 bg-emerald-50/40 border-emerald-200">
              <div className="flex items-center justify-between text-[11px] text-emerald-800 mb-1.5">
                <span className="uppercase font-bold">{n.channel} {n.booking_code ? `· ${n.booking_code}` : ''}</span>
                <span>{fmtDateTime(n.created_at)}</span>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-xs text-slate-900 leading-relaxed">{n.message}</pre>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}

export default function CustomerPortal() {
  return (
    <AppShell
      navItems={CUSTOMER_NAV}
      title="Farmer Portal"
      subtitle="Dharti Agri Rentals · Indore"
      mobileBottomNav
    >
      <Routes>
        <Route index element={<CustomerBookings />} />
        <Route path="fields" element={<CustomerFields />} />
        <Route path="tools" element={<CustomerTools />} />
        <Route path="bills" element={<CustomerBills />} />
        <Route path="messages" element={<CustomerMessages />} />
      </Routes>
    </AppShell>
  );
}
