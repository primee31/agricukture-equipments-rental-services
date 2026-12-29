import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth, roleHome } from './context/AuthContext';
import { ToastProvider } from './components/UI';
import LoginPage from './pages/LoginPage';
import TrackPage from './pages/TrackPage';
import AdminPortal from './pages/AdminPortal';
import ManagerPortal from './pages/ManagerPortal';
import OperatorPortal from './pages/OperatorPortal';
import CustomerPortal from './pages/CustomerPortal';

function RequireRole({ allowed, children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center text-sm font-medium text-slate-500">
        Loading Dharti Agri Rentals...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!allowed.includes(user.role)) return <Navigate to={roleHome(user.role)} replace />;
  return children;
}

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={roleHome(user.role)} replace />;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<HomeRedirect />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/track/:token" element={<TrackPage />} />
            <Route
              path="/admin/*"
              element={
                <RequireRole allowed={['admin']}>
                  <AdminPortal />
                </RequireRole>
              }
            />
            <Route
              path="/manager/*"
              element={
                <RequireRole allowed={['manager', 'admin']}>
                  <ManagerPortal />
                </RequireRole>
              }
            />
            <Route
              path="/operator/*"
              element={
                <RequireRole allowed={['operator', 'admin', 'manager']}>
                  <OperatorPortal />
                </RequireRole>
              }
            />
            <Route
              path="/customer/*"
              element={
                <RequireRole allowed={['customer', 'admin', 'manager']}>
                  <CustomerPortal />
                </RequireRole>
              }
            />
            <Route path="*" element={<HomeRedirect />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
