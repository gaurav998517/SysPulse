import React, { useState, useEffect } from 'react';
import { Menu, Wifi, WifiOff, Laptop, Clock, AlertTriangle } from 'lucide-react';
import { useSocket } from '../../context/SocketContext';
import { Badge } from '../common/Badge';

export const Topbar = ({ onMenuClick, title = 'Overview' }) => {
  const { isConnected, isStale, machineStatus } = useSocket();
  const [timeStr, setTimeStr] = useState(new Date().toLocaleTimeString());

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeStr(new Date().toLocaleTimeString());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const isOnline = machineStatus?.status === 'ONLINE';

  return (
    <header className="h-16 bg-sysDark/80 backdrop-blur-md border-b border-sysBorder sticky top-0 z-20 px-4 sm:px-6 flex items-center justify-between">
      {/* Left: Mobile Menu & Title */}
      <div className="flex items-center gap-3">
        <button
          onClick={onMenuClick}
          className="p-2 -ml-1 text-sysMuted hover:text-sysText hover:bg-sysSecondary rounded-lg lg:hidden"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-base sm:text-lg font-bold text-sysText tracking-tight">{title}</h1>
        </div>
      </div>

      {/* Right: Status Indicators */}
      <div className="flex items-center gap-2 sm:gap-3 text-xs">

        {/* Stale Data Warning — shown when socket reconnected but data is from before disconnect */}
        {isStale && isConnected && (
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sysWarning/10 border border-sysWarning/30 text-sysWarning text-[11px]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Stale data — awaiting live stream</span>
          </div>
        )}

        {/* Disconnected Warning */}
        {!isConnected && (
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sysCritical/10 border border-sysCritical/30 text-sysCritical text-[11px]">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>Dashboard disconnected</span>
          </div>
        )}

        {/* Monitored Host Badge */}
        <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-sysCard border border-sysBorder">
          <Laptop className="w-3.5 h-3.5 text-sysMuted" />
          <span className="font-medium text-sysText truncate max-w-[140px]">
            {machineStatus?.hostname || 'No Agent'}
          </span>
          <Badge variant={isOnline ? 'ONLINE' : 'OFFLINE'} size="xs">
            {isOnline ? 'Online' : 'Offline'}
          </Badge>
        </div>

        {/* Real-time Socket Status Indicator */}
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sysCard border border-sysBorder">
          {isConnected && !isStale ? (
            <>
              <span className="w-2 h-2 rounded-full bg-sysHealthy animate-ping" />
              <span className="hidden sm:inline text-sysMuted text-[11px]">Live</span>
            </>
          ) : isConnected && isStale ? (
            <>
              <span className="w-2 h-2 rounded-full bg-sysWarning" />
              <span className="hidden sm:inline text-sysWarning text-[11px]">Stale</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-sysCritical" />
              <span className="hidden sm:inline text-sysCritical text-[11px]">Offline</span>
            </>
          )}
        </div>

        {/* Local Clock */}
        <div className="hidden lg:flex items-center gap-1.5 text-sysMuted px-2 py-1">
          <Clock className="w-3.5 h-3.5" />
          <span className="font-mono text-[11px]">{timeStr}</span>
        </div>
      </div>
    </header>
  );
};
