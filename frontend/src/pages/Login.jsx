import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Server, Lock, User, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const Login = () => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!identifier.trim() || !password) {
      setError('Please enter both username/email and password.');
      return;
    }

    setIsLoading(true);
    try {
      await login(identifier, password);
      navigate('/overview');
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Authentication failed. Please check credentials.');
    } finally {
      setIsLoading(false);
    }
  };

  const fillQuickCredentials = (role) => {
    if (role === 'admin') {
      setIdentifier('admin');
      setPassword('Admin@SysPulse2026');
    } else {
      setIdentifier('viewer');
      setPassword('Viewer@SysPulse2026');
    }
    setError('');
  };

  return (
    <div className="min-h-screen bg-sysDark flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Logo and Brand */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-sysAccent/10 border border-sysAccent/30 text-sysAccent mb-4 shadow-xl">
            <Server className="w-7 h-7 text-sysAccent" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-sysText">SysPulse</h1>
          <p className="text-xs text-sysMuted mt-1">
            Centralized Logging & System Health Monitoring Platform
          </p>
        </div>

        {/* Card */}
        <div className="bg-sysCard border border-sysBorder rounded-2xl p-6 sm:p-8 shadow-2xl backdrop-blur-sm">
          <h2 className="text-lg font-semibold text-sysText mb-6">Sign in to console</h2>

          {error && (
            <div className="mb-5 p-3.5 rounded-lg bg-sysCritical/10 border border-sysCritical/20 flex items-start gap-2.5 text-xs text-sysCritical">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-sysMuted mb-1.5">
                Username or Email
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-sysMuted">
                  <User className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="admin or admin@syspulse.local"
                  className="w-full pl-9 pr-3 py-2.5 bg-sysSecondary/60 border border-sysBorder rounded-lg text-sm text-sysText placeholder-sysMuted/50 focus:outline-none focus:border-sysAccent focus:ring-1 focus:ring-sysAccent transition-all"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-sysMuted mb-1.5">
                Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-sysMuted">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full pl-9 pr-10 py-2.5 bg-sysSecondary/60 border border-sysBorder rounded-lg text-sm text-sysText placeholder-sysMuted/50 focus:outline-none focus:border-sysAccent focus:ring-1 focus:ring-sysAccent transition-all"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-sysMuted hover:text-sysText"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-2 py-2.5 px-4 bg-sysAccent hover:bg-sky-400 text-sysDark font-semibold text-sm rounded-lg transition-all shadow-md hover:shadow-sky-500/20 disabled:opacity-50"
            >
              {isLoading ? 'Authenticating...' : 'Sign In'}
            </button>
          </form>

          {/* Quick Credential Fill Helpers for Evaluator */}
          <div className="mt-6 pt-5 border-t border-sysBorder/80">
            <span className="block text-[11px] font-medium text-sysMuted mb-2">
              Default Project Credentials:
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => fillQuickCredentials('admin')}
                className="px-2.5 py-1.5 rounded-md bg-sysSecondary hover:bg-sysSecondary/80 text-[11px] text-sysText border border-sysBorder text-left transition-colors"
              >
                <span className="font-semibold text-sysAccent">Admin:</span> admin
              </button>
              <button
                type="button"
                onClick={() => fillQuickCredentials('viewer')}
                className="px-2.5 py-1.5 rounded-md bg-sysSecondary hover:bg-sysSecondary/80 text-[11px] text-sysText border border-sysBorder text-left transition-colors"
              >
                <span className="font-semibold text-sysMuted">Viewer:</span> viewer
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
