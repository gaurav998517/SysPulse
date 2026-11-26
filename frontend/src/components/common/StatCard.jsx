import React from 'react';
import { Badge } from './Badge';

export const StatCard = ({
  title,
  value,
  unit = '%',
  subtitle,
  icon: Icon,
  status = 'healthy',
  trend = null,
  progress = null,
}) => {
  const statusColors = {
    healthy: 'text-sysHealthy border-sysHealthy/20 bg-sysHealthy/5',
    warning: 'text-sysWarning border-sysWarning/20 bg-sysWarning/5',
    critical: 'text-sysCritical border-sysCritical/20 bg-sysCritical/5',
    neutral: 'text-sysAccent border-sysAccent/20 bg-sysAccent/5',
  };

  const barColors = {
    healthy: 'bg-sysHealthy',
    warning: 'bg-sysWarning',
    critical: 'bg-sysCritical',
    neutral: 'bg-sysAccent',
  };

  return (
    <div className="bg-sysCard border border-sysBorder rounded-xl p-5 hover:border-sysBorder/80 transition-all shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-semibold text-sysMuted uppercase tracking-wider">{title}</span>
        {Icon && (
          <div className={`p-2 rounded-lg border ${statusColors[status] || statusColors.neutral}`}>
            <Icon className="w-4 h-4" />
          </div>
        )}
      </div>

      <div className="flex items-baseline gap-1.5 mb-2">
        <span className="text-3xl font-bold tracking-tight text-sysText">{value}</span>
        {unit && <span className="text-sm font-medium text-sysMuted">{unit}</span>}
      </div>

      {progress !== null && (
        <div className="w-full bg-sysSecondary h-1.5 rounded-full overflow-hidden mb-3">
          <div
            className={`h-full rounded-full transition-all duration-500 ${barColors[status] || barColors.neutral}`}
            style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
          />
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-sysMuted">
        <span>{subtitle || 'Real-time telemetry'}</span>
        {trend && (
          <span className={`font-medium ${trend > 0 ? 'text-sysWarning' : 'text-sysHealthy'}`}>
            {trend > 0 ? `+${trend}%` : `${trend}%`}
          </span>
        )}
      </div>
    </div>
  );
};
