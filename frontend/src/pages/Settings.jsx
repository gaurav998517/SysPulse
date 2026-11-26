import React, { useState, useEffect } from 'react';
import {
  Settings as SettingsIcon,
  Sliders,
  Terminal,
  Shield,
  Save,
  CheckCircle2,
  Clock,
  Database,
  Server,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import api from '../services/api';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';

export const Settings = () => {
  const { isAdmin } = useAuth();
  const { lastCommandUpdate, isConnected } = useSocket();

  // ── Thresholds state ─────────────────────────────────────────────────────────
  const [thresholds, setThresholds] = useState({
    cpu: { warning: 75, critical: 90 },
    ram: { warning: 80, critical: 90 },
    disk: { warning: 85, critical: 95 },
  });
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState('');
  const [saveError, setSaveError] = useState('');

  // ── Registered machines (fetched from backend) ───────────────────────────────
  const [machines, setMachines] = useState([]);
  const [selectedMachineId, setSelectedMachineId] = useState('');
  const [isMachinesLoading, setIsMachinesLoading] = useState(false);

  // ── Diagnostic Commands ──────────────────────────────────────────────────────
  const [commandsList, setCommandsList] = useState([]);
  const [isExecutingCmd, setIsExecutingCmd] = useState(false);
  const [selectedResult, setSelectedResult] = useState(null);

  // ── Helper: pick active target while preserving admin selection when valid ──
  const reconcileSelectedMachine = (machineList, currentId) => {
    if (!machineList || machineList.length === 0) return '';
    const current = machineList.find((m) => m.machineId === currentId);
    // Preserve current selection if it still exists and is ONLINE
    if (current && current.status === 'ONLINE') {
      return current.machineId;
    }
    // Prevent an offline machine from remaining selected when an ONLINE machine exists
    const firstOnline = machineList.find((m) => m.status === 'ONLINE');
    if (firstOnline) return firstOnline.machineId;
    // Otherwise keep current if it still exists, or fall back to first machine
    return current ? current.machineId : machineList[0].machineId;
  };

  // ── Fetch thresholds, machines, and recent commands on mount ─────────────────
  useEffect(() => {
    const fetchAll = async () => {
      try {
        const [threshRes, machinesRes, cmdsRes] = await Promise.allSettled([
          api.get('/settings/thresholds'),
          api.get('/machines'),
          api.get('/commands?limit=10'),
        ]);

        if (threshRes.status === 'fulfilled' && threshRes.value.data?.success) {
          setThresholds(threshRes.value.data.data);
        }

        if (machinesRes.status === 'fulfilled' && machinesRes.value.data?.success) {
          const machineList = machinesRes.value.data.data || [];
          setMachines(machineList);
          setSelectedMachineId((prev) => reconcileSelectedMachine(machineList, prev));
        }

        if (cmdsRes.status === 'fulfilled' && cmdsRes.value.data?.success) {
          setCommandsList(cmdsRes.value.data.data || []);
        }
      } catch (err) {
        console.error('Settings fetch error:', err);
      }
    };

    fetchAll();
  }, [lastCommandUpdate]);

  // ── Refresh machine list periodically ────────────────────────────────────────
  useEffect(() => {
    const refreshMachines = async () => {
      try {
        setIsMachinesLoading(true);
        const res = await api.get('/machines');
        if (res.data?.success) {
          const machineList = res.data.data || [];
          setMachines(machineList);
          setSelectedMachineId((prev) => reconcileSelectedMachine(machineList, prev));
        }
      } catch (err) { /* ignore */ }
      finally { setIsMachinesLoading(false); }
    };
    const interval = setInterval(refreshMachines, 30000);
    return () => clearInterval(interval);
  }, []);

  const handleDecommissionMachine = async (machineId) => {
    if (!isAdmin || !machineId) return;
    if (!window.confirm(`Remove obsolete machine registration '${machineId}'?`)) return;
    try {
      await api.delete(`/machines/${encodeURIComponent(machineId)}`);
      const res = await api.get('/machines');
      if (res.data?.success) {
        const machineList = res.data.data || [];
        setMachines(machineList);
        setSelectedMachineId((prev) => reconcileSelectedMachine(machineList, prev));
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to remove machine');
    }
  };

  const handleThresholdSave = async (e) => {
    e.preventDefault();
    if (!isAdmin) return;
    setIsSaving(true);
    setSaveSuccess('');
    setSaveError('');
    try {
      const res = await api.put('/settings/thresholds', thresholds);
      const count = res.data?.reevaluation?.evaluatedMachines?.length ?? 0;
      const evalErrors = res.data?.reevaluation?.errors?.length ?? 0;
      setSaveSuccess(
        `Thresholds saved and reevaluated across ${count} machine(s)` +
        (evalErrors > 0 ? ` (${evalErrors} evaluation warning(s))` : '.')
      );
      setTimeout(() => setSaveSuccess(''), 5000);
    } catch (err) {
      setSaveError(err.response?.data?.message || 'Failed to update thresholds');
      setTimeout(() => setSaveError(''), 5000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleExecuteCommand = async (commandType, params = {}) => {
    if (!isAdmin) {
      alert('Forbidden: Viewer role cannot execute diagnostic commands.');
      return;
    }

    if (!selectedMachineId) {
      alert('Please select a registered machine before dispatching a command.');
      return;
    }

    setIsExecutingCmd(true);
    try {
      const res = await api.post('/commands', {
        machineId: selectedMachineId,
        commandType,
        params,
      });
      if (res.data?.success) {
        setCommandsList((prev) => [res.data.data, ...prev].slice(0, 20));
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to dispatch command');
    } finally {
      setIsExecutingCmd(false);
    }
  };

  const selectedMachine = machines.find((m) => m.machineId === selectedMachineId);

  return (
    <div className="space-y-8">
      {/* Role Banner for Viewer */}
      {!isAdmin && (
        <div className="p-4 bg-sysSecondary/60 border border-sysBorder rounded-2xl flex items-center gap-3 text-xs text-sysMuted">
          <Shield className="w-5 h-5 text-sysAccent shrink-0" />
          <span>
            You are logged in as a <strong>Viewer</strong>. Settings and diagnostic commands are view-only.
            Log in as <strong>admin</strong> to make modifications.
          </span>
        </div>
      )}

      {/* Machine Selector */}
      <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2.5 rounded-xl bg-sysAccent/10 text-sysAccent border border-sysAccent/20">
            <Server className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-sysText">Target Machine</h2>
            <p className="text-xs text-sysMuted">Select the registered agent node for diagnostic commands</p>
          </div>
        </div>

        {machines.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-sysMuted p-3 bg-sysSecondary/30 rounded-xl border border-sysBorder">
            <WifiOff className="w-4 h-4" />
            <span>No agents registered yet. Start the monitoring agent to register a machine.</span>
          </div>
        ) : (
          <div className="flex flex-wrap gap-3 items-center">
            <select
              className="bg-sysSecondary border border-sysBorder text-sysText text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-sysAccent"
              value={selectedMachineId}
              onChange={(e) => setSelectedMachineId(e.target.value)}
              disabled={!isAdmin}
            >
              {machines.map((m) => (
                <option key={m.machineId} value={m.machineId}>
                  {m.hostname} ({m.machineId}) — {m.status}
                </option>
              ))}
            </select>

            {selectedMachine && (
              <div className="flex flex-wrap items-center gap-3 text-xs text-sysMuted">
                <Badge variant={selectedMachine.status}>{selectedMachine.status}</Badge>
                <span>
                  Host: <strong className="text-sysText">{selectedMachine.hostname}</strong> •
                  ID: <code className="text-sysAccent">{selectedMachine.machineId}</code> •
                  OS: <strong className="text-sysText">{selectedMachine.operatingSystem || 'Unknown'}</strong> •
                  Last seen: {selectedMachine.lastHeartbeat
                    ? new Date(selectedMachine.lastHeartbeat).toLocaleString()
                    : 'Never'}
                </span>
                {isAdmin && selectedMachine.status === 'OFFLINE' && (
                  <button
                    type="button"
                    onClick={() => handleDecommissionMachine(selectedMachine.machineId)}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-[11px] font-medium transition-colors"
                  >
                    Remove Offline Node
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Threshold Configuration Section */}
      <div className="bg-sysCard border border-sysBorder rounded-2xl p-6 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2.5 rounded-xl bg-sysAccent/10 text-sysAccent border border-sysAccent/20">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-sysText">Alert Trigger Thresholds</h2>
            <p className="text-xs text-sysMuted">
              Thresholds are persisted in MongoDB and survive backend restarts
            </p>
          </div>
        </div>

        <form onSubmit={handleThresholdSave} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* CPU */}
            <div className="p-4 bg-sysSecondary/40 border border-sysBorder rounded-xl space-y-4">
              <span className="text-xs font-semibold text-sysText block">CPU Thresholds</span>
              <div>
                <label className="flex justify-between text-xs text-sysMuted mb-1">
                  <span>Warning Threshold</span>
                  <span className="font-mono text-sysWarning">{thresholds.cpu?.warning}%</span>
                </label>
                <input
                  type="range" min="50" max="95" disabled={!isAdmin}
                  value={thresholds.cpu?.warning || 75}
                  onChange={(e) => setThresholds({ ...thresholds, cpu: { ...thresholds.cpu, warning: Number(e.target.value) } })}
                  className="w-full accent-sysWarning cursor-pointer disabled:opacity-50"
                />
              </div>
              <div>
                <label className="flex justify-between text-xs text-sysMuted mb-1">
                  <span>Critical (3 consecutive readings)</span>
                  <span className="font-mono text-sysCritical">{thresholds.cpu?.critical}%</span>
                </label>
                <input
                  type="range" min="70" max="99" disabled={!isAdmin}
                  value={thresholds.cpu?.critical || 90}
                  onChange={(e) => setThresholds({ ...thresholds, cpu: { ...thresholds.cpu, critical: Number(e.target.value) } })}
                  className="w-full accent-sysCritical cursor-pointer disabled:opacity-50"
                />
              </div>
            </div>

            {/* RAM */}
            <div className="p-4 bg-sysSecondary/40 border border-sysBorder rounded-xl space-y-4">
              <span className="text-xs font-semibold text-sysText block">Memory Thresholds</span>
              <div>
                <label className="flex justify-between text-xs text-sysMuted mb-1">
                  <span>Warning Threshold</span>
                  <span className="font-mono text-sysWarning">{thresholds.ram?.warning}%</span>
                </label>
                <input
                  type="range" min="50" max="95" disabled={!isAdmin}
                  value={thresholds.ram?.warning || 80}
                  onChange={(e) => setThresholds({ ...thresholds, ram: { ...thresholds.ram, warning: Number(e.target.value) } })}
                  className="w-full accent-sysWarning cursor-pointer disabled:opacity-50"
                />
              </div>
              <div>
                <label className="flex justify-between text-xs text-sysMuted mb-1">
                  <span>Critical Threshold</span>
                  <span className="font-mono text-sysCritical">{thresholds.ram?.critical}%</span>
                </label>
                <input
                  type="range" min="70" max="99" disabled={!isAdmin}
                  value={thresholds.ram?.critical || 90}
                  onChange={(e) => setThresholds({ ...thresholds, ram: { ...thresholds.ram, critical: Number(e.target.value) } })}
                  className="w-full accent-sysCritical cursor-pointer disabled:opacity-50"
                />
              </div>
            </div>

            {/* Disk */}
            <div className="p-4 bg-sysSecondary/40 border border-sysBorder rounded-xl space-y-4">
              <span className="text-xs font-semibold text-sysText block">Disk Volume Thresholds</span>
              <div>
                <label className="flex justify-between text-xs text-sysMuted mb-1">
                  <span>Warning Threshold</span>
                  <span className="font-mono text-sysWarning">{thresholds.disk?.warning}%</span>
                </label>
                <input
                  type="range" min="60" max="95" disabled={!isAdmin}
                  value={thresholds.disk?.warning || 85}
                  onChange={(e) => setThresholds({ ...thresholds, disk: { ...thresholds.disk, warning: Number(e.target.value) } })}
                  className="w-full accent-sysWarning cursor-pointer disabled:opacity-50"
                />
              </div>
              <div>
                <label className="flex justify-between text-xs text-sysMuted mb-1">
                  <span>Critical Threshold</span>
                  <span className="font-mono text-sysCritical">{thresholds.disk?.critical}%</span>
                </label>
                <input
                  type="range" min="75" max="99" disabled={!isAdmin}
                  value={thresholds.disk?.critical || 95}
                  onChange={(e) => setThresholds({ ...thresholds, disk: { ...thresholds.disk, critical: Number(e.target.value) } })}
                  className="w-full accent-sysCritical cursor-pointer disabled:opacity-50"
                />
              </div>
            </div>
          </div>

          {isAdmin && (
            <div className="flex items-center justify-between pt-2">
              <div className="text-xs flex items-center gap-1.5">
                {saveSuccess && (
                  <span className="text-sysHealthy flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    {saveSuccess}
                  </span>
                )}
                {saveError && (
                  <span className="text-sysCritical">{saveError}</span>
                )}
              </div>
              <button
                type="submit" disabled={isSaving}
                className="px-4 py-2 bg-sysAccent hover:bg-sky-400 text-sysDark font-semibold text-xs rounded-lg flex items-center gap-2 transition-all disabled:opacity-50 shadow-sm"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? 'Saving...' : 'Save Thresholds'}</span>
              </button>
            </div>
          )}
        </form>
      </div>

      {/* Safe Diagnostic Commands Section */}
      <div className="bg-sysCard border border-sysBorder rounded-2xl p-6 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2.5 rounded-xl bg-sysHealthy/10 text-sysHealthy border border-sysHealthy/20">
            <Terminal className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-sysText">Safe Diagnostic Commands</h2>
            <p className="text-xs text-sysMuted">
              Allowlisted remote commands dispatched to the selected agent. No arbitrary shell execution.
            </p>
          </div>
        </div>

        {/* Command Launcher Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
          {[
            { type: 'HEALTH_REPORT', label: 'HEALTH_REPORT', desc: 'Hardware snapshot & drives', style: 'bg-sysSecondary/50 hover:bg-sysSecondary border-sysBorder text-sysText' },
            { type: 'AGENT_STATUS', label: 'AGENT_STATUS', desc: 'Agent uptime & queue', style: 'bg-sysSecondary/50 hover:bg-sysSecondary border-sysBorder text-sysText' },
            { type: 'CPU_TEST_START', label: 'CPU_TEST_START', desc: 'Run 15s bounded stress', style: 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/20 text-amber-400', params: { duration: 15 } },
            { type: 'CPU_TEST_STOP', label: 'CPU_TEST_STOP', desc: 'Halt stress test', style: 'bg-rose-500/10 hover:bg-rose-500/20 border-rose-500/20 text-rose-400' },
            { type: 'LOG_DIAGNOSTICS', label: 'LOG_DIAGNOSTICS', desc: 'Check log file status', style: 'bg-sysSecondary/50 hover:bg-sysSecondary border-sysBorder text-sysText' },
          ].map(({ type, label, desc, style, params }) => (
            <button
              key={type}
              disabled={!isAdmin || isExecutingCmd || !selectedMachineId}
              onClick={() => handleExecuteCommand(type, params || {})}
              className={`p-3 border rounded-xl text-left transition-all disabled:opacity-40 ${style}`}
            >
              <span className="text-xs font-semibold block mb-1">{label}</span>
              <span className="text-[11px] text-sysMuted block">{desc}</span>
            </button>
          ))}
        </div>

        {/* Command Execution History Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-sysSecondary/40 text-sysMuted font-semibold border-b border-sysBorder">
                <th className="py-2.5 px-4">Command Type</th>
                <th className="py-2.5 px-4">Machine</th>
                <th className="py-2.5 px-4">Requested By</th>
                <th className="py-2.5 px-4">Dispatched At</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sysBorder/50 font-mono">
              {commandsList.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-sysMuted font-sans">
                    No diagnostic commands executed yet.
                  </td>
                </tr>
              ) : (
                commandsList.map((cmd) => (
                  <tr key={cmd._id} className="hover:bg-sysSecondary/30">
                    <td className="py-2.5 px-4 font-semibold text-sysText font-sans">{cmd.commandType}</td>
                    <td className="py-2.5 px-4 text-sysMuted font-sans text-[11px]">{cmd.machineId}</td>
                    <td className="py-2.5 px-4 text-sysMuted font-sans">{cmd.requestedBy}</td>
                    <td className="py-2.5 px-4 text-sysMuted whitespace-nowrap">
                      {new Date(cmd.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 px-4">
                      <Badge variant={cmd.status} size="xs">{cmd.status}</Badge>
                    </td>
                    <td className="py-2.5 px-4 text-right font-sans">
                      {cmd.result ? (
                        <button
                          onClick={() => setSelectedResult(cmd)}
                          className="text-sysAccent hover:underline text-xs"
                        >
                          View Result
                        </button>
                      ) : (
                        <span className="text-sysMuted text-xs">Pending</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Static Configuration & Retention Info */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sysText font-semibold text-sm">
            <Clock className="w-4 h-4 text-sysAccent" />
            <span>Agent Polling & Telemetry Intervals</span>
          </div>
          <div className="space-y-2 text-xs text-sysMuted">
            {[
              ['System Metrics Sampling:', 'Every 5 seconds'],
              ['Agent Heartbeat Dispatches:', 'Every 15 seconds'],
              ['Node Offline Timeout:', '45 seconds without heartbeat'],
              ['Diagnostic Command Polling:', 'Every 3 seconds'],
            ].map(([label, val]) => (
              <div key={label} className="flex justify-between py-1.5 border-b border-sysBorder/50 last:border-0">
                <span>{label}</span>
                <span className="font-mono text-sysText font-semibold">{val}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sysText font-semibold text-sm">
            <Database className="w-4 h-4 text-sysHealthy" />
            <span>MongoDB Data Retention (TTL)</span>
          </div>
          <div className="space-y-2 text-xs text-sysMuted">
            {[
              ['Metrics Timeseries Retention:', '7 Days (TTL Index)', 'text-sysHealthy'],
              ['Log Storage Retention:', '7 Days (TTL Index)', 'text-sysHealthy'],
              ['Active Alerts Purge Policy:', 'Never automatically deleted', 'text-sysText'],
              ['Threshold Settings:', 'Persistent (MongoDB Settings collection)', 'text-sysHealthy'],
            ].map(([label, val, cls]) => (
              <div key={label} className="flex justify-between py-1.5 border-b border-sysBorder/50 last:border-0">
                <span>{label}</span>
                <span className={`font-mono font-semibold ${cls}`}>{val}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Result Modal */}
      <Modal
        isOpen={!!selectedResult}
        onClose={() => setSelectedResult(null)}
        title={`Command Result: ${selectedResult?.commandType || ''}`}
      >
        {selectedResult && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-sysMuted pb-2 border-b border-sysBorder">
              <span>Status: <strong className="text-sysText">{selectedResult.status}</strong></span>
              <span>Machine: <strong className="text-sysText">{selectedResult.machineId}</strong></span>
              <span>Completed: {selectedResult.completedAt ? new Date(selectedResult.completedAt).toLocaleString() : 'N/A'}</span>
            </div>
            <pre className="p-4 bg-sysDark rounded-xl border border-sysBorder font-mono text-xs text-sysAccent overflow-x-auto max-h-96">
              {JSON.stringify(selectedResult.result, null, 2)}
            </pre>
          </div>
        )}
      </Modal>
    </div>
  );
};
