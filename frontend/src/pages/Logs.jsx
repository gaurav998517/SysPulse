import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  Play,
  Pause,
  Trash2,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Terminal,
  Activity,
  FlaskConical,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { useSocket } from '../context/SocketContext';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { Badge } from '../components/common/Badge';

export const Logs = () => {
  const {
    isConnected,
    liveLogs,
    isLogsPaused,
    pausedBufferCount,
    lastLogReceivedAt,
    selectedLogMachine,
    setSelectedLogMachine,
    pauseLogStream,
    resumeLogStream,
    clearLiveLogs,
  } = useSocket();
  const { isAdmin } = useAuth();

  const [viewMode, setViewMode] = useState('live'); // 'live' or 'historical'
  const [machines, setMachines] = useState([]);

  // Shared / Historical filters
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 50 });
  const [historicalLogs, setHistoricalLogs] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  // Pipeline diagnostic state
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [pipelineStatus, setPipelineStatus] = useState(null);
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagMessage, setDiagMessage] = useState(null);

  const loadMachinesAndStatus = async () => {
    try {
      const [mRes, pRes] = await Promise.allSettled([
        api.get('/machines'),
        api.get('/logs/pipeline-status'),
      ]);
      if (mRes.status === 'fulfilled' && mRes.value.data?.success) {
        setMachines(mRes.value.data.data || []);
      }
      if (pRes.status === 'fulfilled' && pRes.value.data?.success) {
        setPipelineStatus(pRes.value.data.data);
      }
    } catch (err) { /* ignore */ }
  };

  useEffect(() => {
    loadMachinesAndStatus();
    const interval = setInterval(loadMachinesAndStatus, 20000);
    return () => clearInterval(interval);
  }, []);

  // Fetch historical logs from MongoDB (never touches liveLogs)
  const fetchHistorical = async () => {
    setIsLoadingHistory(true);
    try {
      const params = new URLSearchParams({
        page,
        limit: 50,
      });
      if (selectedLogMachine && selectedLogMachine !== 'all') {
        params.append('machineId', selectedLogMachine);
      }
      if (search.trim()) params.append('search', search.trim());
      if (severityFilter !== 'all') params.append('severity', severityFilter);
      if (sourceFilter !== 'all') params.append('source', sourceFilter);
      if (startDate) params.append('startDate', new Date(startDate).toISOString());
      if (endDate) params.append('endDate', new Date(`${endDate}T23:59:59`).toISOString());

      const res = await api.get(`/logs?${params.toString()}`);
      if (res.data?.success) {
        setHistoricalLogs(res.data.data || []);
        setPagination(res.data.pagination || { total: 0, pages: 1, limit: 50 });
      }
    } catch (err) {
      console.error('Fetch logs error:', err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (viewMode === 'historical') {
      fetchHistorical();
    }
  }, [viewMode, page, severityFilter, sourceFilter, selectedLogMachine, startDate, endDate]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (viewMode === 'historical') {
      setPage(1);
      fetchHistorical();
    }
  };

  const handleClearFilters = () => {
    setSearch('');
    setSeverityFilter('all');
    setSourceFilter('all');
    setStartDate('');
    setEndDate('');
    setPage(1);
  };

  const handleRunDiagnosticTest = async () => {
    if (!isAdmin) return;
    setDiagRunning(true);
    setDiagMessage(null);
    try {
      const targetId = selectedLogMachine !== 'all' ? selectedLogMachine : undefined;
      const res = await api.post('/logs/diagnostic-test', { machineId: targetId });
      if (res.data?.success) {
        setDiagMessage({
          ok: true,
          text: `Diagnostic log ingested for ${res.data.data.hostname} (${res.data.data.machineId}).`,
        });
        loadMachinesAndStatus();
      }
    } catch (err) {
      setDiagMessage({
        ok: false,
        text: err.response?.data?.message || 'Diagnostic test failed',
      });
    } finally {
      setDiagRunning(false);
    }
  };

  // Apply live filters in-memory without breaking the stream
  const filteredLiveLogs = useMemo(() => {
    return liveLogs.filter((l) => {
      if (selectedLogMachine !== 'all' && l.machineId !== selectedLogMachine) return false;
      if (severityFilter !== 'all' && l.severity !== severityFilter) return false;
      if (sourceFilter !== 'all' && l.source !== sourceFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const msgMatch = (l.message || '').toLowerCase().includes(q);
        const hostMatch = (l.hostname || '').toLowerCase().includes(q);
        if (!msgMatch && !hostMatch) return false;
      }
      return true;
    });
  }, [liveLogs, selectedLogMachine, severityFilter, sourceFilter, search]);

  // Determine explicit stream status (never report LIVE just because browser socket is connected)
  const selectedMachineObj = machines.find((m) => m.machineId === selectedLogMachine);
  const anyMachineOnline = machines.some((m) => m.status === 'ONLINE');
  const activeAgentDiag = selectedMachineObj?.agentDiagnostics ||
    machines.find((m) => m.status === 'ONLINE')?.agentDiagnostics || null;
  const hasCollectorError = Boolean(activeAgentDiag?.collectorError);
  const genuineLiveLogs = useMemo(
    () => filteredLiveLogs.filter((l) => !l.metadata?.isDiagnosticTest && l.eventId !== 'DIAG_TEST'),
    [filteredLiveLogs]
  );

  const streamState = useMemo(() => {
    if (!isConnected) return { label: 'DISCONNECTED', color: 'bg-rose-500/15 text-rose-400 border-rose-500/30' };
    if (isLogsPaused) return { label: `PAUSED (${pausedBufferCount} buffered)`, color: 'bg-amber-500/15 text-amber-400 border-amber-500/30' };
    if (selectedLogMachine !== 'all' && selectedMachineObj?.status === 'OFFLINE') {
      return { label: 'AGENT OFFLINE', color: 'bg-rose-500/15 text-rose-400 border-rose-500/30' };
    }
    if (selectedLogMachine === 'all' && machines.length > 0 && !anyMachineOnline) {
      return { label: 'AGENT OFFLINE', color: 'bg-rose-500/15 text-rose-400 border-rose-500/30' };
    }
    if (hasCollectorError) {
      return { label: 'COLLECTOR_ERROR', color: 'bg-rose-500/15 text-rose-400 border-rose-500/30' };
    }
    if (genuineLiveLogs.length === 0) {
      return { label: 'IDLE', color: 'bg-sky-500/15 text-sky-400 border-sky-500/30' };
    }
    return { label: 'LIVE', color: 'bg-sysHealthy/15 text-sysHealthy border-sysHealthy/30' };
  }, [isConnected, isLogsPaused, pausedBufferCount, selectedLogMachine, selectedMachineObj, machines.length, anyMachineOnline, hasCollectorError, genuineLiveLogs.length]);

  const currentList = viewMode === 'live' ? filteredLiveLogs : historicalLogs;
  // Separate synthetic diagnostic events from genuine OS/application logs in counters
  const genuineList = currentList.filter((l) => !l.metadata?.isDiagnosticTest && l.eventId !== 'DIAG_TEST');
  const diagCount = currentList.length - genuineList.length;
  const errorCount = genuineList.filter((l) => l.severity === 'ERROR').length;
  const warnCount = genuineList.filter((l) => l.severity === 'WARNING').length;
  const critCount = genuineList.filter((l) => l.severity === 'CRITICAL').length;
  const infoCount = genuineList.filter((l) => l.severity === 'INFO').length;
  const debugCount = genuineList.filter((l) => l.severity === 'DEBUG').length;

  return (
    <div className="space-y-6">
      {/* Top Metric Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-sysCard border border-sysBorder rounded-xl p-4">
          <span className="text-[11px] font-semibold text-sysMuted uppercase tracking-wider block mb-1">
            Genuine Logs {diagCount > 0 ? `(+${diagCount} diag)` : ''}
          </span>
          <span className="text-2xl font-bold text-sysText">
            {viewMode === 'live' ? genuineList.length : pagination.total}
          </span>
        </div>
        <div className="bg-sysCard border border-sysBorder rounded-xl p-4">
          <span className="text-[11px] font-semibold text-red-400 uppercase tracking-wider block mb-1">
            Critical
          </span>
          <span className="text-2xl font-bold text-red-400">{critCount}</span>
        </div>
        <div className="bg-sysCard border border-sysBorder rounded-xl p-4">
          <span className="text-[11px] font-semibold text-rose-400 uppercase tracking-wider block mb-1">
            Errors
          </span>
          <span className="text-2xl font-bold text-rose-400">{errorCount}</span>
        </div>
        <div className="bg-sysCard border border-sysBorder rounded-xl p-4">
          <span className="text-[11px] font-semibold text-sysWarning uppercase tracking-wider block mb-1">
            Warnings
          </span>
          <span className="text-2xl font-bold text-sysWarning">{warnCount}</span>
        </div>
        <div className="bg-sysCard border border-sysBorder rounded-xl p-4">
          <span className="text-[11px] font-semibold text-sky-400 uppercase tracking-wider block mb-1">
            Info
          </span>
          <span className="text-2xl font-bold text-sky-400">{infoCount}</span>
        </div>
        <div className="bg-sysCard border border-sysBorder rounded-xl p-4">
          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-1">
            Debug
          </span>
          <span className="text-2xl font-bold text-slate-400">{debugCount}</span>
        </div>
      </div>

      {/* Filter and Mode Control Bar */}
      <div className="bg-sysCard border border-sysBorder rounded-2xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Mode Switcher + Stream State */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-lg bg-sysSecondary/80 p-1 border border-sysBorder">
              <button
                onClick={() => setViewMode('live')}
                className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-all ${
                  viewMode === 'live'
                    ? 'bg-sysCard text-sysAccent shadow-sm font-semibold'
                    : 'text-sysMuted hover:text-sysText'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Live Console (100 Max)</span>
              </button>
              <button
                onClick={() => {
                  setViewMode('historical');
                  fetchHistorical();
                }}
                className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-all ${
                  viewMode === 'historical'
                    ? 'bg-sysCard text-sysAccent shadow-sm font-semibold'
                    : 'text-sysMuted hover:text-sysText'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Historical Query</span>
              </button>
            </div>

            {viewMode === 'live' && (
              <div className="flex items-center gap-2 text-xs">
                <span className={`px-2.5 py-1 rounded-full border font-mono text-[11px] font-semibold ${streamState.color}`}>
                  {streamState.label}
                </span>
                <span className="text-[11px] text-sysMuted font-mono">
                  Last log: {lastLogReceivedAt ? new Date(lastLogReceivedAt).toLocaleTimeString() : 'None yet'}
                </span>
              </div>
            )}
          </div>

          {/* Live Controls & Diagnostic Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {viewMode === 'live' && (
              <>
                <button
                  onClick={() => (isLogsPaused ? resumeLogStream() : pauseLogStream())}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-all ${
                    isLogsPaused
                      ? 'bg-sysWarning/10 text-sysWarning border-sysWarning/30'
                      : 'bg-sysSecondary text-sysText border-sysBorder hover:bg-sysSecondary/80'
                  }`}
                >
                  {isLogsPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  <span>{isLogsPaused ? 'Resume Stream' : 'Pause Stream'}</span>
                </button>

                <button
                  onClick={clearLiveLogs}
                  className="p-1.5 text-sysMuted hover:text-sysCritical hover:bg-sysSecondary rounded-lg border border-sysBorder transition-colors"
                  title="Clear visible live console (does not delete MongoDB records)"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => { setShowDiagnostics(!showDiagnostics); loadMachinesAndStatus(); }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-sysBorder bg-sysSecondary/60 hover:bg-sysSecondary text-sysText"
            >
              <Activity className="w-3.5 h-3.5 text-sysAccent" />
              <span>Pipeline Status</span>
            </button>

            {isAdmin && (
              <button
                type="button"
                disabled={diagRunning}
                onClick={handleRunDiagnosticTest}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-sysAccent/15 hover:bg-sysAccent/25 text-sysAccent border border-sysAccent/30 disabled:opacity-50"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                <span>{diagRunning ? 'Sending...' : 'Run Diagnostic Test'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Diagnostic Test Feedback */}
        {diagMessage && (
          <div className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            diagMessage.ok
              ? 'bg-sysHealthy/10 border-sysHealthy/30 text-sysHealthy'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
          }`}>
            {diagMessage.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{diagMessage.text}</span>
          </div>
        )}

        {/* Collapsible Pipeline Diagnostic Status */}
        {showDiagnostics && pipelineStatus && (
          <div className="p-4 bg-sysSecondary/40 border border-sysBorder rounded-xl space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 font-mono">
              <div>
                <span className="text-[10px] uppercase text-sysMuted block">Frontend Socket</span>
                <span className={isConnected ? 'text-sysHealthy font-semibold' : 'text-rose-400 font-semibold'}>
                  {isConnected ? 'Connected' : 'Disconnected'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase text-sysMuted block">Backend / DB</span>
                <span className="text-sysText font-semibold">{pipelineStatus.database?.state || 'unknown'}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase text-sysMuted block">Agent Online</span>
                <span className={anyMachineOnline ? 'text-sysHealthy font-semibold' : 'text-rose-400 font-semibold'}>
                  {anyMachineOnline ? 'Yes' : 'No'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase text-sysMuted block">Collector Running</span>
                <span className={activeAgentDiag?.collectorRunning ? 'text-sysHealthy font-semibold' : 'text-amber-400 font-semibold'}>
                  {activeAgentDiag?.collectorRunning ? 'Running' : 'Idle / Unknown'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase text-sysMuted block">Queue / Failed</span>
                <span className="text-sysText">
                  {activeAgentDiag?.queueSize ?? 0} queued / {activeAgentDiag?.failedUploads ?? 0} failed
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase text-sysMuted block">Last Collection</span>
                <span className="text-sysText">
                  {activeAgentDiag?.lastCollectionTime ? new Date(activeAgentDiag.lastCollectionTime).toLocaleTimeString() : 'None'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase text-sysMuted block">Last Upload</span>
                <span className="text-sysText">
                  {activeAgentDiag?.lastSuccessfulUpload ? new Date(activeAgentDiag.lastSuccessfulUpload).toLocaleTimeString() : 'None'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase text-sysMuted block">Last DB Ingestion</span>
                <span className="text-sysText">
                  {pipelineStatus.latestIngestedLogAt ? new Date(pipelineStatus.latestIngestedLogAt).toLocaleTimeString() : 'None'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase text-sysMuted block">Frontend Last Log</span>
                <span className="text-sysText">
                  {lastLogReceivedAt ? new Date(lastLogReceivedAt).toLocaleTimeString() : 'None'}
                </span>
              </div>
              <div className="sm:col-span-3">
                <span className="text-[10px] uppercase text-sysMuted block">Collector / Upload Errors</span>
                <span className={(activeAgentDiag?.collectorError || activeAgentDiag?.lastUploadError) ? 'text-rose-400' : 'text-sysMuted'}>
                  {activeAgentDiag?.collectorError || activeAgentDiag?.lastUploadError || 'None'}
                </span>
              </div>
            </div>

            {pipelineStatus.machines?.length > 0 && (
              <div className="border-t border-sysBorder pt-2 space-y-1">
                <span className="text-[10px] uppercase text-sysMuted font-semibold block">Registered Agents</span>
                <div className="flex flex-wrap gap-2">
                  {pipelineStatus.machines.map((m) => (
                    <span key={m.machineId} className="px-2.5 py-1 bg-sysDark/70 border border-sysBorder rounded-lg font-mono text-[11px]">
                      <strong className="text-sysText">{m.hostname}</strong> ({m.machineId}) • {m.operatingSystem} •{' '}
                      <span className={m.status === 'ONLINE' ? 'text-sysHealthy' : 'text-rose-400'}>{m.status}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Filter Controls */}
        <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-3">
            <select
              value={selectedLogMachine}
              onChange={(e) => { setSelectedLogMachine(e.target.value); setPage(1); }}
              className="w-full px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText focus:outline-none focus:border-sysAccent"
            >
              <option value="all">All Authorized Machines</option>
              {machines.map((m) => (
                <option key={m.machineId} value={m.machineId}>
                  {m.hostname} ({m.machineId}) — {m.status}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3">
            <input
              type="text"
              placeholder="Search keyword..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText placeholder:text-sysMuted focus:outline-none focus:border-sysAccent"
            />
          </div>

          <div className="sm:col-span-2">
            <select
              value={severityFilter}
              onChange={(e) => { setSeverityFilter(e.target.value); setPage(1); }}
              className="w-full px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText focus:outline-none focus:border-sysAccent"
            >
              <option value="all">All Severities</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="ERROR">ERROR</option>
              <option value="WARNING">WARNING</option>
              <option value="INFO">INFO</option>
              <option value="DEBUG">DEBUG</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <select
              value={sourceFilter}
              onChange={(e) => { setSourceFilter(e.target.value); setPage(1); }}
              className="w-full px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText focus:outline-none focus:border-sysAccent"
            >
              <option value="all">All Sources</option>
              <option value="application">Application</option>
              <option value="windows">Windows Events</option>
              <option value="macos">macOS Logs</option>
              <option value="system">System</option>
            </select>
          </div>

          <div className="sm:col-span-2 flex items-center gap-2">
            {viewMode === 'historical' && (
              <button
                type="submit"
                className="w-full py-2 px-3 bg-sysAccent hover:bg-sky-400 text-sysDark font-semibold text-xs rounded-lg transition-colors"
              >
                Query
              </button>
            )}
            <button
              type="button"
              onClick={handleClearFilters}
              className="w-full py-2 px-3 bg-sysSecondary hover:bg-sysSecondary/80 text-sysMuted hover:text-sysText text-xs rounded-lg border border-sysBorder transition-colors"
            >
              Reset
            </button>
          </div>

          {viewMode === 'historical' && (
            <div className="sm:col-span-12 flex flex-wrap items-center gap-3 pt-1">
              <div className="flex items-center gap-2 text-xs text-sysMuted">
                <span>Start:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
                  className="px-2.5 py-1.5 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText"
                />
              </div>
              <div className="flex items-center gap-2 text-xs text-sysMuted">
                <span>End:</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
                  className="px-2.5 py-1.5 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText"
                />
              </div>
            </div>
          )}
        </form>
      </div>

      {/* Main Log Console / Table */}
      <div className="bg-sysCard border border-sysBorder rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-sysSecondary/60 border-b border-sysBorder text-sysMuted font-semibold">
                <th className="py-3 px-4 w-36">Timestamp</th>
                <th className="py-3 px-4 w-44">Machine</th>
                <th className="py-3 px-4 w-28">Severity</th>
                <th className="py-3 px-4 w-28">Source</th>
                <th className="py-3 px-4 w-24">Event ID</th>
                <th className="py-3 px-4">Log Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sysBorder/50 font-mono">
              {currentList.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sysMuted font-sans">
                    {isLoadingHistory ? (
                      <div className="flex items-center justify-center gap-2">
                        <RefreshCw className="w-4 h-4 animate-spin text-sysAccent" />
                        <span>Loading records from MongoDB...</span>
                      </div>
                    ) : viewMode === 'live' ? (
                      'No live logs received yet. Click "Run Diagnostic Test" or wait for agent events.'
                    ) : (
                      'No matching historical log records found.'
                    )}
                  </td>
                </tr>
              ) : (
                currentList.map((log, idx) => (
                  <tr
                    key={log._id || `${log.timestamp}-${idx}`}
                    className="hover:bg-sysSecondary/30 transition-colors"
                  >
                    <td className="py-2.5 px-4 text-sysMuted whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-sans">
                      <span className="text-sysAccent font-medium">{log.hostname || log.machineId}</span>
                      {log.operatingSystem && (
                        <span className="text-[10px] text-sysMuted ml-1.5">({log.operatingSystem})</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      <Badge variant={log.severity} size="xs">
                        {log.severity}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-4 capitalize text-sysText font-sans">
                      {log.source}
                    </td>
                    <td className="py-2.5 px-4 text-sysMuted">
                      {log.eventId || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-sysText max-w-xl truncate" title={log.message}>
                      {(log.metadata?.isDiagnosticTest || log.eventId === 'DIAG_TEST') && (
                        <span className="mr-2 px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 text-[10px] font-sans font-semibold">
                          DIAGNOSTIC
                        </span>
                      )}
                      {log.message}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Historical Pagination Footer */}
        {viewMode === 'historical' && pagination.pages > 1 && (
          <div className="px-5 py-3 border-t border-sysBorder bg-sysSecondary/30 flex items-center justify-between text-xs text-sysMuted">
            <span>
              Showing Page {pagination.page} of {pagination.pages} ({pagination.total} total)
            </span>
            <div className="flex items-center gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg bg-sysCard border border-sysBorder disabled:opacity-40 hover:text-sysText"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                disabled={page >= pagination.pages}
                onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
                className="p-1.5 rounded-lg bg-sysCard border border-sysBorder disabled:opacity-40 hover:text-sysText"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
