import React, { useState, useEffect } from 'react';
import {
  Cpu,
  HardDrive,
  Activity,
  Wifi,
  Server,
  AlertTriangle,
  FileText,
  Clock,
  ShieldCheck,
  RefreshCw,
  HardDriveDownload,
  HardDriveUpload,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { useSocket } from '../context/SocketContext';
import api from '../services/api';
import { StatCard } from '../components/common/StatCard';
import { Badge } from '../components/common/Badge';

export const Overview = () => {
  const {
    machines,
    activeMachineId,
    setActiveMachineId,
    latestMetric: liveMachineMetric,
    metricHistory,
    liveLogs,
    machineStatus,
    alerts,
    isStale,
  } = useSocket();
  const [fetchedLatestMetric, setFetchedLatestMetric] = useState(null);
  const [historyData, setHistoryData] = useState([]);
  const [initialAlerts, setInitialAlerts] = useState([]);
  const [timeFilter, setTimeFilter] = useState('10m'); // '10m', '1h', '24h'
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  const latestMetric = liveMachineMetric || fetchedLatestMetric;

  // Fetch machine-specific latest metric, history, and active alerts when activeMachineId changes
  useEffect(() => {
    const fetchMachineData = async () => {
      try {
        const machineParam = activeMachineId ? `&machineId=${encodeURIComponent(activeMachineId)}` : '';
        const [latestRes, alertsRes] = await Promise.allSettled([
          activeMachineId ? api.get(`/metrics/latest?machineId=${encodeURIComponent(activeMachineId)}`) : Promise.resolve(null),
          api.get(`/alerts?status=ACTIVE&limit=10${machineParam}`),
        ]);
        if (latestRes.status === 'fulfilled' && latestRes.value?.data?.success) {
          setFetchedLatestMetric(latestRes.value.data.data || null);
        } else {
          setFetchedLatestMetric(null);
        }
        if (alertsRes.status === 'fulfilled' && alertsRes.value?.data?.success) {
          setInitialAlerts(alertsRes.value.data.data || []);
        }
      } catch (err) {
        // Fallback to live Socket.IO state
      }
    };
    fetchMachineData();
  }, [activeMachineId]);

  // Merge live Socket.IO alerts over initial fetched alerts (scoped to activeMachineId if selected)
  const activeAlertsList = React.useMemo(() => {
    const map = new Map();
    for (const a of initialAlerts) {
      if (a.status === 'ACTIVE') map.set(a._id || `${a.machineId}-${a.type}-${a.mount}`, a);
    }
    for (const a of alerts) {
      if (activeMachineId && a.machineId !== activeMachineId) continue;
      const key = a._id || `${a.machineId}-${a.type}-${a.mount}`;
      if (a.status === 'RESOLVED') {
        map.delete(key);
      } else {
        map.set(key, a);
      }
    }
    return Array.from(map.values()).slice(0, 6);
  }, [initialAlerts, alerts, activeMachineId]);

  // Fetch historical metrics when timeFilter or activeMachineId changes
  useEffect(() => {
    const fetchHistory = async () => {
      setIsLoadingHistory(true);
      try {
        const machineParam = activeMachineId ? `&machineId=${encodeURIComponent(activeMachineId)}` : '';
        const res = await api.get(`/metrics/history?duration=${timeFilter}&limit=100${machineParam}`);
        if (res.data && res.data.success) {
          const formatted = (res.data.data || []).map((m) => ({
            time: new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            cpu: m.cpuUsage,
            ram: m.ramUsage,
          }));
          setHistoryData(formatted);
        }
      } catch (err) {
        // Fallback
      } finally {
        setIsLoadingHistory(false);
      }
    };

    fetchHistory();
  }, [timeFilter, activeMachineId]);

  // Combine sliding metricHistory when in '10m' live mode
  const displayChartData =
    metricHistory.length > 0 && timeFilter === '10m'
      ? metricHistory.map((m) => ({
          time: new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          cpu: m.cpuUsage,
          ram: m.ramUsage,
        }))
      : historyData;

  const currentCpu = latestMetric?.cpuUsage ?? null;
  const currentRam = latestMetric?.ramUsage ?? null;
  const currentDisk = latestMetric?.diskUsage ?? null;
  const currentLatency = latestMetric?.networkLatency ?? null;

  // Helper: show '—' until first metric arrives instead of 0
  const fmt = (val, decimals = 1) => (val === null || val === undefined ? '—' : val.toFixed(decimals));

  const getStatus = (val, warn = 75, crit = 90) => {
    if (val >= crit) return 'critical';
    if (val >= warn) return 'warning';
    return 'healthy';
  };

  const formatBytes = (bytes = 0) => {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  const formatUptime = (seconds = 0) => {
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    if (d > 0) return `${d}d ${h}h ${m}m`;
    return `${h}h ${m}m`;
  };

  const isOnline = machineStatus?.status === 'ONLINE';
  const hasData = latestMetric !== null;

  return (
    <div className="space-y-6">
      {/* Stale / Connecting banner */}
      {isStale && (
        <div className="bg-yellow-500/10 border border-yellow-500/40 rounded-xl px-4 py-2.5 flex items-center gap-2 text-xs text-yellow-400">
          <Clock className="w-3.5 h-3.5 flex-shrink-0" />
          <span>Connection lost — displaying last known metrics. Live data will resume automatically when the agent reconnects.</span>
        </div>
      )}
      {!isStale && !latestMetric && (
        <div className="bg-sky-500/10 border border-sky-500/30 rounded-xl px-4 py-2.5 flex items-center gap-2 text-xs text-sky-400">
          <RefreshCw className="w-3.5 h-3.5 flex-shrink-0 animate-spin" />
          <span>Waiting for the first telemetry packet from the monitoring agent…</span>
        </div>
      )}
      {/* Top Node Banner */}
      <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-sysSecondary flex items-center justify-center text-sysAccent border border-sysBorder">
            <Server className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-sysText">
                {machineStatus?.hostname || 'No Agent Connected'}
              </h2>
              <Badge variant={isOnline ? 'ONLINE' : 'OFFLINE'}>
                {isOnline ? 'ONLINE' : 'OFFLINE'}
              </Badge>
            </div>
            <p className="text-xs text-sysMuted mt-0.5">
              {machineStatus?.machineId ? `ID: ${machineStatus.machineId} • ` : ''}
              OS: {machineStatus?.systemInfo?.distro || machineStatus?.operatingSystem || 'Unknown'} •
              {machineStatus?.systemInfo?.cpuModel ? ` CPU: ${machineStatus.systemInfo.cpuModel} • ` : ' '}
              Cores: {machineStatus?.systemInfo?.cores ?? '—'} • RAM: {machineStatus?.systemInfo?.totalMemory ? formatBytes(machineStatus.systemInfo.totalMemory) : '—'}
              {machineStatus?.lastHeartbeat ? ` • Last seen: ${new Date(machineStatus.lastHeartbeat).toLocaleTimeString()}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-sysMuted border-t md:border-t-0 pt-3 md:pt-0 border-sysBorder">
          {machines.length > 0 && (
            <select
              value={activeMachineId}
              onChange={(e) => setActiveMachineId(e.target.value)}
              aria-label="Select monitored machine"
              className="bg-sysSecondary border border-sysBorder text-sysText text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-sysAccent"
            >
              {machines.map((m) => (
                <option key={m.machineId} value={m.machineId}>
                  {m.hostname} ({m.operatingSystem || 'Unknown'}) — {m.status}
                </option>
              ))}
            </select>
          )}
          <div>
            <span className="block text-[10px] uppercase font-semibold text-sysMuted">Uptime</span>
            <span className="font-mono text-sysText font-medium">
              {latestMetric ? formatUptime(latestMetric.uptime) : '—'}
            </span>
          </div>
          <div className="h-7 w-[1px] bg-sysBorder" />
          <div>
            <span className="block text-[10px] uppercase font-semibold text-sysMuted">Network Latency</span>
            <span className="font-mono text-sysAccent font-medium">
              {currentLatency !== null ? `${currentLatency} ms` : '— ms'}
            </span>
          </div>
          <div className="h-7 w-[1px] bg-sysBorder" />
          <div>
            <span className="block text-[10px] uppercase font-semibold text-sysMuted">Overall Health</span>
            <span className="font-semibold text-sysHealthy">Nominal</span>
          </div>
        </div>
      </div>

      {/* 4 Primary Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="CPU Utilization"
          value={fmt(currentCpu)}
          unit={currentCpu !== null ? '%' : ''}
          icon={Cpu}
          status={currentCpu !== null ? getStatus(currentCpu, 75, 90) : 'neutral'}
          progress={currentCpu ?? 0}
          subtitle={latestMetric?.cpuCores ? `${latestMetric.cpuCores.length} logical cores` : 'Awaiting agent…'}
        />

        <StatCard
          title="Memory Utilization"
          value={fmt(currentRam)}
          unit={currentRam !== null ? '%' : ''}
          icon={Activity}
          status={currentRam !== null ? getStatus(currentRam, 80, 90) : 'neutral'}
          progress={currentRam ?? 0}
          subtitle={latestMetric ? `${formatBytes(latestMetric.ramUsed)} / ${formatBytes(latestMetric.ramTotal)}` : 'Awaiting agent…'}
        />

        <StatCard
          title="Primary Disk Storage"
          value={fmt(currentDisk)}
          unit={currentDisk !== null ? '%' : ''}
          icon={HardDrive}
          status={currentDisk !== null ? getStatus(currentDisk, 85, 95) : 'neutral'}
          progress={currentDisk ?? 0}
          subtitle={latestMetric?.diskDrives?.[0] ? `${latestMetric.diskDrives[0].mount} volume` : 'Awaiting agent…'}
        />

        <StatCard
          title="Network Throughput"
          value={latestMetric ? formatBytes(latestMetric.networkReceivedRate || 0) : '—'}
          unit={latestMetric ? '/s' : ''}
          icon={Wifi}
          status="neutral"
          subtitle={latestMetric ? `Tx: ${formatBytes(latestMetric.networkSentRate || 0)}/s` : 'Awaiting agent…'}
        />
      </div>

      {/* Main Charts & Breakdown Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* System Performance Time-series Chart */}
        <div className="lg:col-span-2 bg-sysCard border border-sysBorder rounded-2xl p-5 flex flex-col shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-sysText">System Performance Telemetry</h3>
              <p className="text-xs text-sysMuted">Live CPU and RAM utilization trends</p>
            </div>

            {/* Time Filter Tabs */}
            <div className="inline-flex rounded-lg bg-sysSecondary/70 p-1 border border-sysBorder self-start sm:self-auto">
              {['10m', '1h', '24h'].map((filter) => (
                <button
                  key={filter}
                  onClick={() => setTimeFilter(filter)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${
                    timeFilter === filter
                      ? 'bg-sysCard text-sysAccent shadow-sm font-semibold'
                      : 'text-sysMuted hover:text-sysText'
                  }`}
                >
                  {filter === '10m' ? '10 Min (Live)' : filter === '1h' ? '1 Hour' : '24 Hours'}
                </button>
              ))}
            </div>
          </div>

          <div className="h-72 w-full pt-2">
            {displayChartData.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-sysMuted text-xs">
                <RefreshCw className="w-6 h-6 animate-spin mb-2 text-sysAccent" />
                <span>Collecting telemetry from agent...</span>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={displayChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="cpuGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#38BDF8" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#38BDF8" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="ramGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#22C55E" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#22C55E" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="time"
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    tickFormatter={(v) => `${v}%`}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#151F30',
                      borderColor: '#273449',
                      borderRadius: '8px',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                  />
                  <Legend
                    wrapperStyle={{ paddingTop: '10px', fontSize: '12px' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="cpu"
                    name="CPU Load %"
                    stroke="#38BDF8"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#cpuGradient)"
                  />
                  <Area
                    type="monotone"
                    dataKey="ram"
                    name="RAM Usage %"
                    stroke="#22C55E"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#ramGradient)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Resource Breakdown: Disk Volumes & Network I/O */}
        <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 flex flex-col justify-between shadow-sm space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-sysText mb-1">Disk Volumes</h3>
            <p className="text-xs text-sysMuted mb-3">Multi-drive storage capacity</p>

            <div className="space-y-3">
              {latestMetric?.diskDrives && latestMetric.diskDrives.length > 0 ? (
                latestMetric.diskDrives.map((drive) => (
                  <div key={drive.mount} className="p-3 bg-sysSecondary/50 border border-sysBorder rounded-xl">
                    <div className="flex justify-between items-center text-xs mb-1.5">
                      <span className="font-semibold text-sysText flex items-center gap-1.5">
                        <HardDrive className="w-3.5 h-3.5 text-sysAccent" />
                        Drive {drive.mount}
                      </span>
                      <span className="font-mono text-sysMuted">{drive.usePercent}% used</span>
                    </div>
                    <div className="w-full bg-sysDark h-2 rounded-full overflow-hidden mb-1.5">
                      <div
                        className={`h-full rounded-full ${
                          drive.usePercent >= 90
                            ? 'bg-sysCritical'
                            : drive.usePercent >= 75
                            ? 'bg-sysWarning'
                            : 'bg-sysHealthy'
                        }`}
                        style={{ width: `${Math.min(100, drive.usePercent)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-sysMuted">
                      <span>Used: {formatBytes(drive.used)}</span>
                      <span>Total: {formatBytes(drive.size)}</span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-xs text-sysMuted p-4 text-center">No volume data yet</div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-sysBorder">
            <h4 className="text-xs font-semibold text-sysMuted uppercase tracking-wider mb-2">
              Cumulative Network I/O
            </h4>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 bg-sysSecondary/40 rounded-lg border border-sysBorder">
                <div className="flex items-center gap-1.5 text-sysMuted text-[11px] mb-1">
                  <HardDriveDownload className="w-3 h-3 text-sysHealthy" />
                  Received (Rx)
                </div>
                <div className="font-mono font-semibold text-sysText">
                  {formatBytes(latestMetric?.networkReceivedBytes || 0)}
                </div>
              </div>
              <div className="p-2.5 bg-sysSecondary/40 rounded-lg border border-sysBorder">
                <div className="flex items-center gap-1.5 text-sysMuted text-[11px] mb-1">
                  <HardDriveUpload className="w-3 h-3 text-sysAccent" />
                  Transmitted (Tx)
                </div>
                <div className="font-mono font-semibold text-sysText">
                  {formatBytes(latestMetric?.networkSentBytes || 0)}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Grid: Recent Alerts & Recent Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Alerts */}
        <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-sysText flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-sysWarning" />
                Active Alerts
              </h3>
              <p className="text-xs text-sysMuted">Threshold breaches and abnormal conditions</p>
            </div>
          </div>

          <div className="space-y-2.5">
            {activeAlertsList.length === 0 ? (
              <div className="p-6 text-center text-sysMuted text-xs bg-sysSecondary/20 rounded-xl border border-sysBorder">
                <ShieldCheck className="w-7 h-7 text-sysHealthy mx-auto mb-2 opacity-80" />
                <span>All systems healthy. No active alerts detected.</span>
              </div>
            ) : (
              activeAlertsList.map((alert) => {
                const mount = alert.diskMount || alert.mount || alert.metadata?.mount;
                const val = alert.metricValue ?? alert.metadata?.diskUsage ?? alert.metadata?.cpuUsage ?? alert.metadata?.ramUsage;
                const threshold = alert.threshold ?? (alert.severity === 'CRITICAL' ? alert.metadata?.criticalThreshold : alert.metadata?.warningThreshold);
                const hostLabel = alert.hostname || alert.metadata?.hostname || 'Unknown Machine';
                const osLabel = alert.operatingSystem || alert.metadata?.operatingSystem || 'Unknown';

                return (
                  <div
                    key={alert._id || `${alert.machineId}-${alert.type}-${mount}`}
                    className="p-3.5 bg-sysSecondary/40 border border-sysBorder rounded-xl flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant={alert.severity} size="xs">
                          {alert.severity}
                        </Badge>
                        <span className="text-xs font-bold text-sysText">{alert.type}</span>
                      </div>
                      <div className="text-[11px] text-sysText/90 font-mono space-y-0.5">
                        <div>
                          Machine: <span className="font-semibold text-sysAccent">{hostLabel}</span>{' '}
                          <span className="text-sysMuted">({alert.machineId})</span> •{' '}
                          <span>{osLabel}</span>
                        </div>
                        {mount && (
                          <div>Disk: <span className="text-sysText">{mount}</span></div>
                        )}
                        {typeof val === 'number' && (
                          <div className="text-sysMuted">
                            Usage: <span className="text-sysText font-semibold">{val.toFixed(1)}%</span>
                            {threshold != null && (
                              <span> • {alert.severity === 'CRITICAL' ? 'Critical' : 'Warning'} threshold: {threshold}%</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-[10px] text-sysMuted font-mono whitespace-nowrap">
                      {new Date(alert.lastObservedAt || alert.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Recent Logs Preview */}
        <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-sysText flex items-center gap-2">
                <FileText className="w-4 h-4 text-sysAccent" />
                Live Log Stream
              </h3>
              <p className="text-xs text-sysMuted">Real-time application &amp; system event feed</p>
            </div>
          </div>

          <div className="space-y-2 font-mono text-xs">
            {liveLogs.filter((l) => !activeMachineId || l.machineId === activeMachineId).length === 0 ? (
              <div className="p-6 text-center text-sysMuted text-xs bg-sysSecondary/20 rounded-xl border border-sysBorder font-sans">
                Awaiting incoming log stream from monitoring agent...
              </div>
            ) : (
              liveLogs
                .filter((l) => !activeMachineId || l.machineId === activeMachineId)
                .slice(0, 5)
                .map((log, idx) => (
                <div
                  key={log._id || idx}
                  className="p-2.5 bg-sysDark/70 border border-sysBorder rounded-lg flex items-center justify-between gap-2 overflow-hidden"
                >
                  <div className="flex items-center gap-2 truncate">
                    <Badge variant={log.severity} size="xs">
                      {log.severity}
                    </Badge>
                    <span className="text-[11px] text-sysAccent font-sans shrink-0">
                      [{log.hostname || log.machineId}]
                    </span>
                    <span className="text-sysText truncate">{log.message}</span>
                  </div>
                  <span className="text-[10px] text-sysMuted whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
