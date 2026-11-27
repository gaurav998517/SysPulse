import React from 'react';

export const Badge = ({ variant = 'neutral', children, size = 'sm' }) => {
  const sizeClasses = size === 'xs' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs';

  const styles = {
    DEBUG: 'bg-slate-500/15 text-slate-400 border border-slate-500/30',
    INFO: 'bg-sky-500/10 text-sky-400 border border-sky-500/20',
    WARNING: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
    ERROR: 'bg-rose-500/15 text-rose-400 border border-rose-500/30',
    CRITICAL: 'bg-red-900/40 text-red-300 border border-red-500/50 animate-pulse font-semibold',
    ONLINE: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
    OFFLINE: 'bg-slate-500/10 text-slate-400 border border-slate-500/20',
    ACTIVE: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
    ACKNOWLEDGED: 'bg-blue-500/10 text-blue-400 border border-blue-500/20',
    RESOLVED: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
    neutral: 'bg-slate-800 text-slate-300 border border-slate-700',
  };

  const styleClass = styles[variant] || styles.neutral;

  return (
    <span className={`inline-flex items-center gap-1.5 font-medium rounded-md uppercase tracking-wider ${sizeClasses} ${styleClass}`}>
      {children}
    </span>
  );
};
