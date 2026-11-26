import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Activity,
  FileText,
  AlertTriangle,
  Settings,
  LogOut,
  ShieldCheck,
  Eye,
  Server,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export const Sidebar = ({ isOpen, onClose }) => {
  const { user, logout, isAdmin } = useAuth();

  const navItems = [
    { label: 'Overview', to: '/overview', icon: LayoutDashboard },
    { label: 'Performance', to: '/performance', icon: Activity },
    { label: 'Logs', to: '/logs', icon: FileText },
    { label: 'Alerts', to: '/alerts', icon: AlertTriangle },
    { label: 'Settings', to: '/settings', icon: Settings },
  ];

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
        />
      )}

      <aside
        className={`fixed top-0 bottom-0 left-0 z-40 w-64 bg-sysSidebar border-r border-sysBorder flex flex-col transition-transform duration-300 ease-in-out lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Logo and Brand */}
        <div className="h-16 flex items-center gap-3 px-6 border-b border-sysBorder">
          <div className="w-9 h-9 rounded-xl bg-sysAccent/10 border border-sysAccent/30 flex items-center justify-center text-sysAccent shadow-inner">
            <Server className="w-5 h-5 text-sysAccent" />
          </div>
          <div>
            <div className="text-base font-bold tracking-tight text-sysText flex items-center gap-1.5">
              SysPulse
              <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-sysAccent/15 text-sysAccent border border-sysAccent/30">
                v1.0
              </span>
            </div>
            <div className="text-[11px] text-sysMuted">Infrastructure Monitor</div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-6 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onClose}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-sysCard text-sysAccent border border-sysBorder font-semibold shadow-sm'
                      : 'text-sysMuted hover:text-sysText hover:bg-sysSecondary/50'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* User Profile & Role */}
        <div className="p-4 border-t border-sysBorder bg-sysSecondary/20">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-8 h-8 rounded-full bg-sysCard border border-sysBorder flex items-center justify-center text-sysAccent font-bold text-xs uppercase">
              {user?.username ? user.username.substring(0, 2) : 'SP'}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-sysText truncate">{user?.username}</div>
              <div className="flex items-center gap-1 text-[11px] text-sysMuted">
                {isAdmin ? (
                  <ShieldCheck className="w-3 h-3 text-sysAccent" />
                ) : (
                  <Eye className="w-3 h-3 text-sysMuted" />
                )}
                <span className="capitalize">{user?.role || 'Viewer'}</span>
              </div>
            </div>
          </div>

          <button
            onClick={logout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-sysMuted hover:text-sysCritical hover:bg-sysCritical/10 border border-sysBorder hover:border-sysCritical/30 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>
    </>
  );
};
