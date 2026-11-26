import React, { useState, useEffect } from 'react';
import {
  FileText,
  Search,
  Filter,
  Play,
  Pause,
  Trash2,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Terminal,
} from 'lucide-react';
import { useSocket } from '../context/SocketContext';
import api from '../services/api';
import { Badge } from '../components/common/Badge';

export const Logs = () => {
  const { liveLogs, clearLiveLogs } = useSocket();
  const [isPaused, setIsPaused] = useState(false);
  const [displayLogs, setDisplayLogs] = useState([]);
  const [viewMode, setViewMode] = useState('live'); // 'live' or 'historical'

  // Historical query filters & state
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 50 });
  const [historicalLogs, setHistoricalLogs] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  // Sync live logs when not paused
  useEffect(() => {
    if (!isPaused && viewMode === 'live') {
      setDisplayLogs(liveLogs);
    }
  }, [liveLogs, isPaused, viewMode]);

  // Fetch historical logs from backend
  const fetchHistorical = async () => {
    setIsLoadingHistory(true);
    try {
      const params = new URLSearchParams({
        page,
        limit: 50,
      });
      if (search.trim()) params.append('search', search.trim());
      if (severityFilter !== 'all') params.append('severity', severityFilter);
      if (sourceFilter !== 'all') params.append('source', sourceFilter);

      const res = await api.get(`/logs?${params.toString()}`);
      if (res.data?.success) {
        setHistoricalLogs(res.data.data);
        setPagination(res.data.pagination);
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
  }, [viewMode, page, severityFilter, sourceFilter]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setViewMode('historical');
    setPage(1);
    fetchHistorical();
  };

  const handleClearFilters = () => {
    setSearch('');
    setSeverityFilter('all');
    setSourceFilter('all');
    setPage(1);
    if (viewMode === 'historical') {
      setTimeout(fetchHistorical, 50);
    }
  };

  // Compute counters from live & historical
  const currentList = viewMode === 'live' ? displayLogs : historicalLogs;
  const errorCount = currentList.filter((l) => l.severity === 'ERROR').length;
  const warnCount = currentList.filter((l) => l.severity === 'WARNING').length;
  const critCount = currentList.filter((l) => l.severity === 'CRITICAL').length;

  return (
    <div className="space-y-6">
      {/* Top Metric Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-sysCard border border-sysBorder rounded-xl p-4">
          <span className="text-[11px] font-semibold text-sysMuted uppercase tracking-wider block mb-1">
            Total In View
          </span>
          <span className="text-2xl font-bold text-sysText">
            {viewMode === 'live' ? displayLogs.length : pagination.total}
          </span>
        </div>
        <div className="bg-sysCard border border-sysBorder rounded-xl p-4">
          <span className="text-[11px] font-semibold text-sysCritical uppercase tracking-wider block mb-1">
            Critical
          </span>
          <span className="text-2xl font-bold text-sysCritical">{critCount}</span>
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
      </div>

      {/* Filter and Mode Control Bar */}
      <div className="bg-sysCard border border-sysBorder rounded-2xl p-4 space-y-4">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Mode Switcher */}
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

          {/* Live Controls */}
          {viewMode === 'live' && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsPaused(!isPaused)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-all ${
                  isPaused
                    ? 'bg-sysWarning/10 text-sysWarning border-sysWarning/30'
                    : 'bg-sysSecondary text-sysText border-sysBorder hover:bg-sysSecondary/80'
                }`}
              >
                {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{isPaused ? 'Resume Stream' : 'Pause Stream'}</span>
              </button>

              <button
                onClick={clearLiveLogs}
                className="p-1.5 text-sysMuted hover:text-sysCritical hover:bg-sysSecondary rounded-lg border border-sysBorder transition-colors"
                title="Clear live console"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Search & Filters */}
        <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-5 relative">
            <Search className="w-4 h-4 absolute left-3 top-3 text-sysMuted pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by message text, keyword, exception..."
              className="w-full pl-9 pr-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText placeholder-sysMuted/50 focus:outline-none focus:border-sysAccent"
            />
          </div>

          <div className="sm:col-span-3">
            <select
              value={severityFilter}
              onChange={(e) => {
                setSeverityFilter(e.target.value);
                setViewMode('historical');
              }}
              className="w-full px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText focus:outline-none focus:border-sysAccent"
            >
              <option value="all">All Severities</option>
              <option value="INFO">INFO</option>
              <option value="WARNING">WARNING</option>
              <option value="ERROR">ERROR</option>
              <option value="CRITICAL">CRITICAL</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <select
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value);
                setViewMode('historical');
              }}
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
            <button
              type="submit"
              className="w-full py-2 px-3 bg-sysAccent hover:bg-sky-400 text-sysDark font-semibold text-xs rounded-lg transition-colors"
            >
              Apply
            </button>
            <button
              type="button"
              onClick={handleClearFilters}
              className="py-2 px-3 bg-sysSecondary hover:bg-sysSecondary/80 text-sysMuted hover:text-sysText text-xs rounded-lg border border-sysBorder transition-colors"
            >
              Reset
            </button>
          </div>
        </form>
      </div>

      {/* Main Log Console / Table */}
      <div className="bg-sysCard border border-sysBorder rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-sysSecondary/60 border-b border-sysBorder text-sysMuted font-semibold">
                <th className="py-3 px-4 w-36">Timestamp</th>
                <th className="py-3 px-4 w-28">Severity</th>
                <th className="py-3 px-4 w-28">Source</th>
                <th className="py-3 px-4 w-24">Event ID</th>
                <th className="py-3 px-4">Log Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sysBorder/50 font-mono">
              {currentList.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-sysMuted font-sans">
                    {isLoadingHistory ? (
                      <div className="flex items-center justify-center gap-2">
                        <RefreshCw className="w-4 h-4 animate-spin text-sysAccent" />
                        <span>Loading records from MongoDB...</span>
                      </div>
                    ) : (
                      'No matching log records found.'
                    )}
                  </td>
                </tr>
              ) : (
                currentList.map((log, idx) => (
                  <tr
                    key={log._id || idx}
                    className="hover:bg-sysSecondary/30 transition-colors"
                  >
                    <td className="py-2.5 px-4 text-sysMuted whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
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
                    <td className="py-2.5 px-4 text-sysText max-w-xl truncate">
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
