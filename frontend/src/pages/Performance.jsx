import React, { useState, useEffect } from 'react';
import {
  Cpu,
  Activity,
  HardDrive,
  Wifi,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
  BarChart2,
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts';
import { useSocket } from '../context/SocketContext';
import api from '../services/api';

export const Performance = () => {
  const { machines, activeMachineId, setActiveMachineId, latestMetric, metricHistory } = useSocket();
  const [duration, setDuration] = useState('1h');
  const [history, setHistory] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const fetchHistory = async () => {
      setIsLoading(true);
      try {
        const machineParam = activeMachineId ? `&machineId=${encodeURIComponent(activeMachineId)}` : '';
        const res = await api.get(`/metrics/history?duration=${duration}&limit=120${machineParam}`);
        if (res.data?.success) {
          const mapped = (res.data.data || []).map((m) => ({
            time: new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            cpu: m.cpuUsage,
            ram: m.ramUsage,
            networkSentRate: (m.networkSentRate || 0) / 1024, // in KB/s
            networkReceivedRate: (m.networkReceivedRate || 0) / 1024, // in KB/s
            latency: m.networkLatency ?? null,
          }));
          setHistory(mapped);
        }
      } catch (err) {
        // Fallback
      } finally {
        setIsLoading(false);
      }
    };

    fetchHistory();
  }, [duration, activeMachineId]);

  const displayData =
    metricHistory.length > 0 && duration === '10m'
      ? metricHistory.map((m) => ({
          time: new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          cpu: m.cpuUsage,
          ram: m.ramUsage,
          networkSentRate: (m.networkSentRate || 0) / 1024,
          networkReceivedRate: (m.networkReceivedRate || 0) / 1024,
          latency: m.networkLatency ?? null,
        }))
      : history;

  const formatBytes = (bytes = 0) => {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  return (
    <div className="space-y-6">
      {/* Top Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-sysCard border border-sysBorder rounded-2xl p-4">
        <div>
          <h2 className="text-base font-bold text-sysText">Detailed System Analytics</h2>
          <p className="text-xs text-sysMuted">Hardware telemetry and I/O throughput breakdown</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {machines.length > 0 && (
            <select
              value={activeMachineId}
              onChange={(e) => setActiveMachineId(e.target.value)}
              aria-label="Select machine for performance analytics"
              className="bg-sysSecondary border border-sysBorder text-sysText text-xs rounded-lg px-3 py-1.5 focus:outline-none focus:border-sysAccent"
            >
              {machines.map((m) => (
                <option key={m.machineId} value={m.machineId}>
                  {m.hostname} ({m.operatingSystem || 'Unknown'}) — {m.status}
                </option>
              ))}
            </select>
          )}
          <div className="inline-flex rounded-lg bg-sysSecondary/80 p-1 border border-sysBorder">
          {[
            { label: '10 Min (Live)', val: '10m' },
            { label: '1 Hour', val: '1h' },
            { label: '24 Hours', val: '24h' },
            { label: '7 Days', val: '7d' },
          ].map((item) => (
            <button
              key={item.val}
              onClick={() => setDuration(item.val)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all ${
                duration === item.val
                  ? 'bg-sysCard text-sysAccent shadow-sm font-semibold'
                  : 'text-sysMuted hover:text-sysText'
              }`}
            >
              {item.label}
            </button>
          ))}
          </div>
        </div>
      </div>

      {/* CPU Section */}
      <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-sysAccent/10 text-sysAccent border border-sysAccent/20">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-sysText">CPU Processing Load</h3>
              <p className="text-xs text-sysMuted">Current: {latestMetric?.cpuUsage || 0}%</p>
            </div>
          </div>
        </div>

        {/* Core Breakdown */}
        {latestMetric?.cpuCores && latestMetric.cpuCores.length > 0 && (
          <div className="space-y-2 pt-2">
            <span className="text-[11px] font-semibold text-sysMuted uppercase tracking-wider">
              Logical Core Workload Distribution ({latestMetric.cpuCores.length} Cores)
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
              {latestMetric.cpuCores.map((c) => (
                <div key={c.core} className="p-2.5 bg-sysSecondary/40 border border-sysBorder rounded-lg text-xs">
                  <div className="flex justify-between text-[11px] text-sysMuted mb-1">
                    <span>Core {c.core}</span>
                    <span className="font-mono text-sysText">{c.usage}%</span>
                  </div>
                  <div className="w-full bg-sysDark h-1.5 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        c.usage >= 90 ? 'bg-sysCritical' : c.usage >= 75 ? 'bg-sysWarning' : 'bg-sysAccent'
                      }`}
                      style={{ width: `${Math.min(100, c.usage)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* CPU Chart */}
        <div className="h-64 w-full pt-4">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={displayData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1B293B" />
              <XAxis dataKey="time" stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} />
              <YAxis domain={[0, 100]} stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#151F30',
                  borderColor: '#273449',
                  borderRadius: '8px',
                  color: '#F1F5F9',
                  fontSize: '12px',
                }}
              />
              <Line type="monotone" dataKey="cpu" name="CPU Usage %" stroke="#38BDF8" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Memory Section */}
      <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-sysHealthy/10 text-sysHealthy border border-sysHealthy/20">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-sysText">Physical RAM Allocation</h3>
              <p className="text-xs text-sysMuted">
                Used: {formatBytes(latestMetric?.ramUsed || 0)} / Total: {formatBytes(latestMetric?.ramTotal || 0)}
              </p>
            </div>
          </div>
        </div>

        <div className="h-64 w-full pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={displayData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1B293B" />
              <XAxis dataKey="time" stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} />
              <YAxis domain={[0, 100]} stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#151F30',
                  borderColor: '#273449',
                  borderRadius: '8px',
                  color: '#F1F5F9',
                  fontSize: '12px',
                }}
              />
              <Line type="monotone" dataKey="ram" name="Memory Usage %" stroke="#22C55E" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Disk & Network Analytics */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Disks */}
        <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 shadow-sm">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-sysText">Storage Drive Details</h3>
              <p className="text-xs text-sysMuted">Mount points & read/write throughput</p>
            </div>
          </div>

          <div className="space-y-4">
            {latestMetric?.diskDrives?.map((drive) => (
              <div key={drive.mount} className="p-3.5 bg-sysSecondary/50 border border-sysBorder rounded-xl space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-semibold text-sysText">Drive {drive.mount} ({drive.type})</span>
                  <span className="font-mono text-sysMuted">{drive.usePercent}%</span>
                </div>
                <div className="w-full bg-sysDark h-2 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${drive.usePercent >= 90 ? 'bg-sysCritical' : 'bg-sysAccent'}`}
                    style={{ width: `${Math.min(100, drive.usePercent)}%` }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] text-sysMuted pt-1">
                  <div>Used: <span className="text-sysText font-medium">{formatBytes(drive.used)}</span></div>
                  <div>Free: <span className="text-sysText font-medium">{formatBytes(drive.available)}</span></div>
                  <div>Total: <span className="text-sysText font-medium">{formatBytes(drive.size)}</span></div>
                </div>
              </div>
            ))}

            <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
              <div className="p-3 bg-sysSecondary/40 rounded-xl border border-sysBorder">
                <span className="text-[11px] text-sysMuted block mb-1">Disk Read Rate</span>
                <span className="font-mono font-semibold text-sysText">
                  {formatBytes(latestMetric?.diskReadRate || 0)}/s
                </span>
              </div>
              <div className="p-3 bg-sysSecondary/40 rounded-xl border border-sysBorder">
                <span className="text-[11px] text-sysMuted block mb-1">Disk Write Rate</span>
                <span className="font-mono font-semibold text-sysText">
                  {formatBytes(latestMetric?.diskWriteRate || 0)}/s
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Network */}
        <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 shadow-sm">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="p-2 rounded-lg bg-sky-500/10 text-sky-400 border border-sky-500/20">
              <Wifi className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-sysText">Network Telemetry</h3>
              <p className="text-xs text-sysMuted">Throughput rate & round-trip latency</p>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={displayData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1B293B" />
                <XAxis dataKey="time" stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                <YAxis stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} tickFormatter={(v) => `${v.toFixed(0)} KB/s`} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#151F30',
                    borderColor: '#273449',
                    borderRadius: '8px',
                    color: '#F1F5F9',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Line type="monotone" dataKey="networkReceivedRate" name="Rx (KB/s)" stroke="#22C55E" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="networkSentRate" name="Tx (KB/s)" stroke="#38BDF8" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
