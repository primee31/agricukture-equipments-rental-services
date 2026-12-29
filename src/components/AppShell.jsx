import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Sprout, LogOut, Menu, X, Globe, ExternalLink,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const ROLE_META = {
  admin: { label: 'Owner / Admin', labelHi: 'मालिक / एडमिन', color: 'bg-brand-800 text-white' },
  manager: { label: 'Operations Manager', labelHi: 'मैनेजर', color: 'bg-sky-700 text-white' },
  operator: { label: 'Field Operator', labelHi: 'ऑपरेटर', color: 'bg-harvest-600 text-white' },
  customer: { label: 'Farmer Portal', labelHi: 'किसान पोर्टल', color: 'bg-emerald-700 text-white' },
};

export function AppShell({ navItems = [], title, subtitle, children, mobileBottomNav = false }) {
  const { user, logout, lang, toggleLang } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const meta = ROLE_META[user?.role] || ROLE_META.customer;

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-canvas flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-borderline z-30">
        <div className="px-5 py-5 border-b border-borderline flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-brand-700 text-white flex items-center justify-center shrink-0">
            <Sprout className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 leading-tight truncate">Dharti Agri Rentals</p>
            <p className="text-[11px] text-slate-500 truncate">Indore · 0% GST Platform</p>
          </div>
        </div>

        <div className="px-4 pt-4 pb-2">
          <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-semibold ${meta.color}`}>
            {lang === 'hi' ? meta.labelHi : meta.label}
          </span>
        </div>

        <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-brand-50 text-brand-800 font-semibold'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{lang === 'hi' && item.labelHi ? item.labelHi : item.label}</span>
                {item.badge > 0 && (
                  <span className="ml-auto bg-red-100 text-red-700 text-[10px] font-bold px-2 py-0.5 rounded-full">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-borderline space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-brand-100 text-brand-800 font-bold text-xs flex items-center justify-center shrink-0">
              {(user?.name || 'D').slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 truncate">{user?.name}</p>
              <p className="text-[11px] text-slate-500 truncate">{user?.phone}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => toggleLang()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-borderline text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Globe className="w-3.5 h-3.5" />
              {lang === 'hi' ? 'English' : 'हिंदी'}
            </button>
            <button
              onClick={handleLogout}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-borderline text-xs font-medium text-slate-600 hover:bg-red-50 hover:text-red-700 hover:border-red-200"
              title="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setSidebarOpen(false)} />
          <aside className="relative w-72 max-w-[82vw] bg-white h-full flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-borderline flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-brand-700 text-white flex items-center justify-center">
                  <Sprout className="w-4 h-4" />
                </div>
                <span className="text-sm font-bold text-slate-900">Dharti Agri</span>
              </div>
              <button onClick={() => setSidebarOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setSidebarOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium ${
                        isActive ? 'bg-brand-50 text-brand-800 font-semibold' : 'text-slate-600'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4" />
                    <span>{lang === 'hi' && item.labelHi ? item.labelHi : item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="p-4 border-t border-borderline flex items-center gap-2">
              <button
                onClick={() => toggleLang()}
                className="flex-1 py-2 rounded-xl border border-borderline text-xs font-semibold"
              >
                {lang === 'hi' ? 'Switch to English' : 'हिंदी में देखें'}
              </button>
              <button
                onClick={handleLogout}
                className="px-3 py-2 rounded-xl bg-red-50 text-red-700 text-xs font-semibold"
              >
                Exit
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="sticky top-0 z-20 h-14 bg-white/90 backdrop-blur border-b border-borderline px-4 sm:px-6 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">{title || meta.label}</p>
              {subtitle && <p className="text-[11px] text-slate-500 truncate hidden sm:block">{subtitle}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => navigate('/track/TK-2005')}
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Live Queue Demo
            </button>
            <button
              onClick={() => toggleLang()}
              className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-borderline text-xs font-medium text-slate-700"
            >
              <Globe className="w-3.5 h-3.5" />
              {lang === 'hi' ? 'EN' : 'हि'}
            </button>
          </div>
        </header>

        <main className={`flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto ${mobileBottomNav ? 'pb-24 lg:pb-8' : ''}`}>
          {children}
        </main>

        {/* Optional Mobile Bottom Nav (Operator & Customer smooth phone UX) */}
        {mobileBottomNav && (
          <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-borderline px-2 py-1.5 flex items-center justify-around no-print">
            {navItems.slice(0, 5).map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex flex-col items-center gap-0.5 px-2.5 py-1.5 rounded-xl text-[10px] font-semibold transition-colors ${
                      isActive ? 'text-brand-700 bg-brand-50' : 'text-slate-500'
                    }`
                  }
                >
                  <Icon className="w-5 h-5" />
                  <span className="truncate max-w-[68px]">
                    {lang === 'hi' && item.labelHi ? item.labelHi : item.shortLabel || item.label}
                  </span>
                </NavLink>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
