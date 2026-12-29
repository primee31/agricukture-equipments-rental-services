import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiFetch, getToken, setToken } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lang, setLang] = useState('en');
  const [settings, setSettings] = useState({ bigha_to_acre: '0.625', gst_rate: '0', season_name: 'Rabi 2026 (Wheat)' });

  const loadMe = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch('/api/auth/me');
      setUser(data.user);
      setLang(data.user.language || 'en');
    } catch {
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMe();
    apiFetch('/api/auth/public/bootstrap')
      .then((d) => {
        if (d.settings) setSettings((prev) => ({ ...prev, ...d.settings }));
      })
      .catch(() => {});
  }, [loadMe]);

  const login = async (identifier, password) => {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { identifier, password },
    });
    setToken(data.token);
    setUser(data.user);
    setLang(data.user.language || 'en');
    return data.user;
  };

  const register = async (payload) => {
    const data = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: payload,
    });
    setToken(data.token);
    setUser(data.user);
    setLang(data.user.language || 'hi');
    return data.user;
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    setToken(null);
    setUser(null);
  };

  const toggleLang = async (nextLang) => {
    const target = nextLang || (lang === 'en' ? 'hi' : 'en');
    setLang(target);
    if (user) {
      try {
        await apiFetch('/api/auth/language', { method: 'PATCH', body: { language: target } });
        setUser((prev) => (prev ? { ...prev, language: target } : prev));
      } catch {}
    }
  };

  const bighaFactor = Number(settings.bigha_to_acre) || 0.625;

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        lang,
        settings,
        setSettings,
        bighaFactor,
        login,
        register,
        logout,
        refreshUser: loadMe,
        toggleLang,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
}

export function roleHome(role) {
  if (role === 'admin') return '/admin';
  if (role === 'manager') return '/manager';
  if (role === 'operator') return '/operator';
  return '/customer';
}
