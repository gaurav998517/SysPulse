import React, { useState, useEffect } from 'react';
import {
  Settings as SettingsIcon,
  Sliders,
  Terminal,
  Shield,
  Save,
  Play,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Clock,
  Database,
  FileCode,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import api from '../services/api';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';

export const Settings = () => {
  const { isAdmin } = useAuth();
  const { machineStatus, lastCommandUpdate } = useSocket();

  // Thresholds state
  const [thresholds, setThresholds] = useState({
    cpu: { warning: 75, critical: 90 },
    ram: { warning: 80, critical: 90 },
    disk: { warning: 85, critical: 95 },
  });

  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Diagnostic Commands State
  const [commandsList, setCommandsList] = useState([]);
  const [isExecutingCmd, setIsExecutingCmd] = useState(false);
  const [selectedResult, setSelectedResult] = useState(null);

  // Fetch thresholds & recent commands
  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await api.get('/settings/thresholds');
        if (res.data?.success && res.data.data) {
          setThresholds(res.data.data);
        }
      } catch (err) {
        console.error('Failed to load threshold settings:', err);
      }
    };

    const fetchCommands = async () => {
      try {
        const res = await api.get('/commands?limit=10');
        if (res.data?.success) {
          setCommandsList(res.data.data);
        }
      } catch (err) {
        console.error('Failed to load commands:', err);
      }
    };

    fetchSettings();
    fetchCommands();
  }, [lastCommandUpdate]);

  const handleThresholdSave = async (e) => {
    e.preventDefault();
    if (!isAdmin) return;

    setIsSaving(true);
    setSaveSuccess(false);

    try {
      await api.put('/settings/thresholds', thresholds);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update thresholds');
    } finally {
      setIsSaving(false);
    }
  };

  const handleExecuteCommand = async (commandType, params = {}) => {
    if (!isAdmin) {
      alert('Forbidden: Viewer role cannot execute diagnostic commands.');
      return;
    }

    setIsExecutingCmd(true);
    try {
      const res = await api.post('/commands', {
        machineId: machineStatus?.machineId || 'windows-primary-node',
        commandType,
        params,
      });

      if (res.data?.success) {
        setCommandsList((prev) => [res.data.data, ...prev]);
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to dispatch command');
    } finally {
      setIsExecutingCmd(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Role Banner if Viewer */}
      {!isAdmin && (
        <div className="p-4 bg-sysSecondary/60 border border-sysBorder rounded-2xl flex items-center gap-3 text-xs text-sysMuted">
          <Shield className="w-5 h-5 text-sysAccent shrink-0" />
          <span>
            You are logged in as a <strong>Viewer</strong>. Settings and diagnostic commands are view-only.
            Log in as <strong>admin</strong> to make modifications.
          </span>
        </div>
      )}

      {/* Threshold Configuration Section */}
      <div className="bg-sysCard border border-sysBorder rounded-2xl p-6 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2.5 rounded-xl bg-sysAccent/10 text-sysAccent border border-sysAccent/20">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-sysText">Alert Trigger Thresholds</h2>
            <p className="text-xs text-sysMuted">
              Adjust warning and critical limits for automated incident detection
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
                  type="range"
                  min="50"
                  max="95"
                  disabled={!isAdmin}
                  value={thresholds.cpu?.warning || 75}
                  onChange={(e) =>
                    setThresholds({
                      ...thresholds,
                      cpu: { ...thresholds.cpu, warning: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-sysWarning cursor-pointer disabled:opacity-50"
                />
              </div>

              <div>
                <label className="flex justify-between text-xs text-sysMuted mb-1">
                  <span>Critical (3 consecutive readings)</span>
                  <span className="font-mono text-sysCritical">{thresholds.cpu?.critical}%</span>
                </label>
                <input
                  type="range"
                  min="70"
                  max="99"
                  disabled={!isAdmin}
                  value={thresholds.cpu?.critical || 90}
                  onChange={(e) =>
                    setThresholds({
                      ...thresholds,
                      cpu: { ...thresholds.cpu, critical: Number(e.target.value) },
                    })
                  }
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
                  type="range"
                  min="50"
                  max="95"
                  disabled={!isAdmin}
                  value={thresholds.ram?.warning || 80}
                  onChange={(e) =>
                    setThresholds({
                      ...thresholds,
                      ram: { ...thresholds.ram, warning: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-sysWarning cursor-pointer disabled:opacity-50"
                />
              </div>

              <div>
                <label className="flex justify-between text-xs text-sysMuted mb-1">
                  <span>Critical Threshold</span>
                  <span className="font-mono text-sysCritical">{thresholds.ram?.critical}%</span>
                </label>
                <input
                  type="range"
                  min="70"
                  max="99"
                  disabled={!isAdmin}
                  value={thresholds.ram?.critical || 90}
                  onChange={(e) =>
                    setThresholds({
                      ...thresholds,
                      ram: { ...thresholds.ram, critical: Number(e.target.value) },
                    })
                  }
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
                  type="range"
                  min="60"
                  max="95"
                  disabled={!isAdmin}
                  value={thresholds.disk?.warning || 85}
                  onChange={(e) =>
                    setThresholds({
                      ...thresholds,
                      disk: { ...thresholds.disk, warning: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-sysWarning cursor-pointer disabled:opacity-50"
                />
              </div>

              <div>
                <label className="flex justify-between text-xs text-sysMuted mb-1">
                  <span>Critical Threshold</span>
                  <span className="font-mono text-sysCritical">{thresholds.disk?.critical}%</span>
                </label>
                <input
                  type="range"
                  min="75"
                  max="99"
                  disabled={!isAdmin}
                  value={thresholds.disk?.critical || 95}
                  onChange={(e) =>
                    setThresholds({
                      ...thresholds,
                      disk: { ...thresholds.disk, critical: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-sysCritical cursor-pointer disabled:opacity-50"
                />
              </div>
            </div>
          </div>

          {isAdmin && (
            <div className="flex items-center justify-between pt-2">
              <div className="text-xs text-sysHealthy flex items-center gap-1.5">
                {saveSuccess && (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Threshold settings saved successfully!</span>
                  </>
                )}
              </div>

              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 bg-sysAccent hover:bg-sky-400 text-sysDark font-semibold text-xs rounded-lg flex items-center gap-2 transition-all disabled:opacity-50 shadow-sm"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? 'Updating...' : 'Save Thresholds'}</span>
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
              Allowlisted remote commands dispatched to the agent. No arbitrary shells permitted.
            </p>
          </div>
        </div>

        {/* Command Launcher Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
          <button
            disabled={!isAdmin || isExecutingCmd}
            onClick={() => handleExecuteCommand('HEALTH_REPORT')}
            className="p-3 bg-sysSecondary/50 hover:bg-sysSecondary border border-sysBorder rounded-xl text-left transition-all disabled:opacity-40"
          >
            <span className="text-xs font-semibold text-sysText block mb-1">HEALTH_REPORT</span>
            <span className="text-[11px] text-sysMuted block">Hardware snapshot & drives</span>
          </button>

          <button
            disabled={!isAdmin || isExecutingCmd}
            onClick={() => handleExecuteCommand('AGENT_STATUS')}
            className="p-3 bg-sysSecondary/50 hover:bg-sysSecondary border border-sysBorder rounded-xl text-left transition-all disabled:opacity-40"
          >
            <span className="text-xs font-semibold text-sysText block mb-1">AGENT_STATUS</span>
            <span className="text-[11px] text-sysMuted block">Agent uptime & queue</span>
          </button>

          <button
            disabled={!isAdmin || isExecutingCmd}
            onClick={() => handleExecuteCommand('CPU_TEST_START', { duration: 15 })}
            className="p-3 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/20 rounded-xl text-left transition-all disabled:opacity-40"
          >
            <span className="text-xs font-semibold text-amber-400 block mb-1">CPU_TEST_START</span>
            <span className="text-[11px] text-sysMuted block">Run 15s bounded stress</span>
          </button>

          <button
            disabled={!isAdmin || isExecutingCmd}
            onClick={() => handleExecuteCommand('CPU_TEST_STOP')}
            className="p-3 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 rounded-xl text-left transition-all disabled:opacity-40"
          >
            <span className="text-xs font-semibold text-rose-400 block mb-1">CPU_TEST_STOP</span>
            <span className="text-[11px] text-sysMuted block">Halt stress test</span>
          </button>

          <button
            disabled={!isAdmin || isExecutingCmd}
            onClick={() => handleExecuteCommand('LOG_DIAGNOSTICS')}
            className="p-3 bg-sysSecondary/50 hover:bg-sysSecondary border border-sysBorder rounded-xl text-left transition-all disabled:opacity-40"
          >
            <span className="text-xs font-semibold text-sysText block mb-1">LOG_DIAGNOSTICS</span>
            <span className="text-[11px] text-sysMuted block">Check sample log file</span>
          </button>
        </div>

        {/* Command Execution History Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-sysSecondary/40 text-sysMuted font-semibold border-b border-sysBorder">
                <th className="py-2.5 px-4">Command Type</th>
                <th className="py-2.5 px-4">Requested By</th>
                <th className="py-2.5 px-4">Dispatched At</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sysBorder/50 font-mono">
              {commandsList.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-sysMuted font-sans">
                    No diagnostic commands executed yet.
                  </td>
                </tr>
              ) : (
                commandsList.map((cmd) => (
                  <tr key={cmd._id} className="hover:bg-sysSecondary/30">
                    <td className="py-2.5 px-4 font-semibold text-sysText font-sans">
                      {cmd.commandType}
                    </td>
                    <td className="py-2.5 px-4 text-sysMuted font-sans">{cmd.requestedBy}</td>
                    <td className="py-2.5 px-4 text-sysMuted whitespace-nowrap">
                      {new Date(cmd.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 px-4">
                      <Badge variant={cmd.status} size="xs">
                        {cmd.status}
                      </Badge>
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
                        <span className="text-sysMuted text-xs">Pending execution</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Static Configuration & Retention Specifications */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sysText font-semibold text-sm">
            <Clock className="w-4 h-4 text-sysAccent" />
            <span>Agent Polling & Telemetry Intervals</span>
          </div>
          <div className="space-y-2 text-xs text-sysMuted">
            <div className="flex justify-between py-1.5 border-b border-sysBorder/50">
              <span>System Metrics Sampling:</span>
              <span className="font-mono text-sysText font-semibold">Every 5 seconds</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-sysBorder/50">
              <span>Agent Heartbeat Dispatches:</span>
              <span className="font-mono text-sysText font-semibold">Every 15 seconds</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-sysBorder/50">
              <span>Node Offline Timeout:</span>
              <span className="font-mono text-sysText font-semibold">45 seconds without heartbeat</span>
            </div>
            <div className="flex justify-between py-1.5">
              <span>Diagnostic Command Polling:</span>
              <span className="font-mono text-sysText font-semibold">Every 3 seconds</span>
            </div>
          </div>
        </div>

        <div className="bg-sysCard border border-sysBorder rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sysText font-semibold text-sm">
            <Database className="w-4 h-4 text-sysHealthy" />
            <span>MongoDB Data Retention (TTL)</span>
          </div>
          <div className="space-y-2 text-xs text-sysMuted">
            <div className="flex justify-between py-1.5 border-b border-sysBorder/50">
              <span>Metrics Timeseries Retention:</span>
              <span className="font-mono text-sysHealthy font-semibold">7 Days (TTL Index)</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-sysBorder/50">
              <span>Log Storage Retention:</span>
              <span className="font-mono text-sysHealthy font-semibold">7 Days (TTL Index)</span>
            </div>
            <div className="flex justify-between py-1.5">
              <span>Active Alerts Purge Policy:</span>
              <span className="font-mono text-sysText font-semibold">Never automatically deleted</span>
            </div>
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
              <span>Executed: {selectedResult.completedAt ? new Date(selectedResult.completedAt).toLocaleString() : 'N/A'}</span>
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
