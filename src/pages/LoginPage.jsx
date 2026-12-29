import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sprout, ShieldCheck, CalendarClock, Tractor, Users, ArrowRight, ExternalLink,
} from 'lucide-react';
import { useAuth, roleHome } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { Button, InputField, inputCls, useToast } from '../components/UI';

const DEMO_ROLES = [
  {
    role: 'admin',
    title: 'Owner / Admin',
    desc: 'Profitability, EMIs, 40% subsidy, village dues & fleet rates',
    identifier: '9826000001',
    icon: ShieldCheck,
    accent: 'bg-brand-800 text-white',
  },
  {
    role: 'manager',
    title: 'Operations Manager',
    desc: 'Voice bookings, smart calendar, small tool QR & maintenance',
    identifier: '9826000002',
    icon: CalendarClock,
    accent: 'bg-sky-700 text-white',
  },
  {
    role: 'operator',
    title: 'Field Operator',
    desc: 'Mobile job logs, offline sync, field photo, sign-off & diesel',
    identifier: '9826000101',
    icon: Tractor,
    accent: 'bg-harvest-600 text-white',
  },
  {
    role: 'customer',
    title: 'Farmer / Customer',
    desc: 'Book machines, live queue ETA, saved bigha fields & 0% GST bills',
    identifier: '9826000201',
    icon: Users,
    accent: 'bg-emerald-700 text-white',
  },
];

export default function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const { push } = useToast();

  const [mode, setMode] = useState('login');
  const [identifier, setIdentifier] = useState('9826000001');
  const [password, setPassword] = useState('dharti123');
  const [villages, setVillages] = useState([]);
  const [signup, setSignup] = useState({ name: '', phone: '', village_id: '', password: '', language: 'hi' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch('/api/auth/public/bootstrap')
      .then((d) => {
        setVillages(d.villages || []);
        if (d.villages?.[0]) setSignup((s) => ({ ...s, village_id: String(d.villages[0].id) }));
      })
      .catch(() => {});
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const user = await login(identifier, password);
      push(`Welcome back, ${user.name}`);
      navigate(roleHome(user.role));
    } catch (err) {
      push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const quickLogin = async (demo) => {
    setBusy(true);
    try {
      const user = await login(demo.identifier, 'dharti123');
      push(`Signed in as ${demo.title}`);
      navigate(roleHome(user.role));
    } catch (err) {
      push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const user = await register({ ...signup, village_id: Number(signup.village_id) });
      push(`Account created! Welcome, ${user.name}`);
      navigate('/customer');
    } catch (err) {
      push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col lg:flex-row">
      {/* Left Calm Editorial Panel */}
      <div className="lg:w-1/2 bg-brand-800 text-white p-8 sm:p-12 lg:p-16 flex flex-col justify-between">
        <div>
          <div className="inline-flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center">
              <Sprout className="w-6 h-6 text-harvest-300" />
            </div>
            <div>
              <p className="text-lg font-bold tracking-tight">Dharti Agri Rentals</p>
              <p className="text-xs text-brand-200">Indore, Madhya Pradesh · Digital Backbone</p>
            </div>
          </div>

          <h1 className="mt-10 text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">
            One unified platform from booking call to harvest payment.
          </h1>
          <p className="mt-4 text-brand-100 text-sm sm:text-base max-w-lg leading-relaxed">
            Built for Dharti Agri Rentals serving 1,200 small farmers across 40 villages — replacing diaries, missed calls, paper slips, and the khata credit book.
          </p>

          <div className="mt-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ['1,200', 'Farmers'],
              ['40', 'Villages'],
              ['17+', 'Heavy Fleet'],
              ['0%', 'GST Exempt'],
            ].map(([val, lbl]) => (
              <div key={lbl} className="rounded-xl bg-white/5 border border-white/10 px-3.5 py-3">
                <p className="text-xl font-bold text-harvest-300 tabular-nums">{val}</p>
                <p className="text-[11px] text-brand-200 mt-0.5">{lbl}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-brand-200">
          <span>Soybean (Monsoon) · Wheat (Winter) · Indore Region</span>
          <button
            onClick={() => navigate('/track/TK-2005')}
            className="inline-flex items-center gap-1.5 text-harvest-300 hover:text-harvest-200 font-semibold"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Try Farmer Live Queue Link
          </button>
        </div>
      </div>

      {/* Right Auth + Quick Role Portal Selection */}
      <div className="lg:w-1/2 p-6 sm:p-10 lg:p-14 flex items-center justify-center">
        <div className="w-full max-w-md space-y-6">
          {/* Quick Role Switcher Cards */}
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
              Enter a Role Section (One-Click Demo)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {DEMO_ROLES.map((d) => {
                const Icon = d.icon;
                return (
                  <button
                    key={d.role}
                    type="button"
                    disabled={busy}
                    onClick={() => quickLogin(d)}
                    className="group text-left bg-white border border-borderline hover:border-brand-400 rounded-2xl p-3.5 shadow-card transition-all hover:shadow-soft flex items-start gap-3 disabled:opacity-60"
                  >
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${d.accent}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 group-hover:text-brand-800 flex items-center gap-1">
                        {d.title}
                        <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </p>
                      <p className="text-[11px] text-slate-500 leading-snug mt-0.5">{d.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-borderline rounded-2xl p-6 shadow-card">
            <div className="flex gap-1 p-1 bg-canvas rounded-xl mb-5">
              <button
                type="button"
                onClick={() => setMode('login')}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                  mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setMode('register')}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                  mode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                New Farmer Signup
              </button>
            </div>

            {mode === 'login' ? (
              <form onSubmit={handleLogin} className="space-y-4">
                <InputField label="Mobile Number or Email">
                  <input
                    className={inputCls}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="9826000001 or admin@dharti.in"
                    required
                  />
                </InputField>
                <InputField label="Password" hint="Demo password for all accounts: dharti123">
                  <input
                    type="password"
                    className={inputCls}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </InputField>
                <Button type="submit" disabled={busy} className="w-full" size="lg">
                  {busy ? 'Signing in...' : 'Sign In'}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <InputField label="Farmer Full Name">
                  <input
                    className={inputCls}
                    value={signup.name}
                    onChange={(e) => setSignup({ ...signup, name: e.target.value })}
                    placeholder="e.g. Rajesh Patel"
                    required
                  />
                </InputField>
                <div className="grid grid-cols-2 gap-3">
                  <InputField label="Mobile Number">
                    <input
                      className={inputCls}
                      value={signup.phone}
                      onChange={(e) => setSignup({ ...signup, phone: e.target.value })}
                      placeholder="98260xxxxx"
                      required
                    />
                  </InputField>
                  <InputField label="Village">
                    <select
                      className={inputCls}
                      value={signup.village_id}
                      onChange={(e) => setSignup({ ...signup, village_id: e.target.value })}
                      required
                    >
                      {villages.map((v) => (
                        <option key={v.id} value={v.id}>{v.name} ({v.name_hi})</option>
                      ))}
                    </select>
                  </InputField>
                </div>
                <InputField label="Create Password">
                  <input
                    type="password"
                    className={inputCls}
                    value={signup.password}
                    onChange={(e) => setSignup({ ...signup, password: e.target.value })}
                    placeholder="Minimum 6 characters"
                    required
                  />
                </InputField>
                <Button type="submit" disabled={busy} className="w-full" size="lg">
                  {busy ? 'Creating account...' : 'Create Farmer Account'}
                </Button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
