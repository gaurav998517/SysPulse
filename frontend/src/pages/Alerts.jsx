import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  Info,
} from 'lucide-react';
import { useSocket } from '../context/SocketContext';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';

export const Alerts = () => {
  const { alerts: liveAlerts } = useSocket();
  const { isAdmin } = useAuth();

  const [alertsList, setAlertsList] = useState([]);
  const [machines, setMachines] = useState([]);
  const [counts, setCounts] = useState({ active: 0, critical: 0, acknowledged: 0, resolved: 0 });
  const [severityFilter, setSeverityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [machineFilter, setMachineFilter] = useState('all');
  const [hostnameFilter, setHostnameFilter] = useState('');
  const [osFilter, setOsFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedAlert, setSelectedAlert] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [actionLoadingId, setActionLoadingId] = useState(null);

  useEffect(() => {
    api.get('/machines')
      .then((res) => { if (res.data?.success) setMachines(res.data.data || []); })
      .catch(() => {});
  }, []);

  const fetchAlerts = async () => {
    setIsLoading(true);
    setFetchError('');
    try {
      const params = new URLSearchParams();
      if (severityFilter !== 'all') params.append('severity', severityFilter);
      if (statusFilter !== 'all') params.append('status', statusFilter);
      if (typeFilter !== 'all') params.append('type', typeFilter);
      if (machineFilter !== 'all') params.append('machineId', machineFilter);
      if (hostnameFilter.trim()) params.append('hostname', hostnameFilter.trim());
      if (osFilter !== 'all') params.append('operatingSystem', osFilter);
      if (startDate) params.append('startDate', new Date(startDate).toISOString());
      if (endDate) params.append('endDate', new Date(`${endDate}T23:59:59`).toISOString());

      const res = await api.get(`/alerts?${params.toString()}`);
      if (res.data?.success) {
        setAlertsList(res.data.data);
        if (res.data.counts) {
          setCounts(res.data.counts);
        }
      }
    } catch (err) {
      setFetchError(err.response?.data?.message || 'Failed to load alerts from backend.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAlerts();
  }, [severityFilter, statusFilter, typeFilter, machineFilter, hostnameFilter, osFilter, startDate, endDate, liveAlerts]);

  const handleAcknowledge = async (id) => {
    if (!isAdmin) return;
    setActionLoadingId(id);
    try {
      await api.patch(`/alerts/${id}/acknowledge`);
      await fetchAlerts();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to acknowledge alert');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleResolve = async (id) => {
    if (!isAdmin) return;
    setActionLoadingId(id);
    try {
      await api.patch(`/alerts/${id}/resolve`);
      await fetchAlerts();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to resolve alert');
    } finally {
      setActionLoadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Metric Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-sysCard border border-sysBorder rounded-xl p-4">
          <span className="text-[11px] font-semibold text-sysWarning uppercase tracking-wider block mb-1">
            Active Alerts
          </span>
          <span className="text-2xl font-bold text-sysWarning">{counts.active}</span>
        </div>
        <div className="bg-sysCard border border-sysBorder rounded-xl p-4">
          <span className="text-[11px] font-semibold text-sysCritical uppercase tracking-wider block mb-1">
            Critical Alerts
          </span>
          <span className="text-2xl font-bold text-sysCritical">{counts.critical}</span>
        </div>
        <div className="bg-sysCard border border-sysBorder rounded-xl p-4">
          <span className="text-[11px] font-semibold text-sky-400 uppercase tracking-wider block mb-1">
            Acknowledged
          </span>
          <span className="text-2xl font-bold text-sky-400">{counts.acknowledged}</span>
        </div>
        <div className="bg-sysCard border border-sysBorder rounded-xl p-4">
          <span className="text-[11px] font-semibold text-sysHealthy uppercase tracking-wider block mb-1">
            Resolved
          </span>
          <span className="text-2xl font-bold text-sysHealthy">{counts.resolved}</span>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-sysCard border border-sysBorder rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-sysText">Alert Inventory</h2>
            <p className="text-xs text-sysMuted">Automated threshold triggers &amp; incident lifecycle</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('all');
              setSeverityFilter('all');
              setTypeFilter('all');
              setMachineFilter('all');
              setHostnameFilter('');
              setOsFilter('all');
              setStartDate('');
              setEndDate('');
            }}
            className="px-3 py-1.5 bg-sysSecondary hover:bg-sysSecondary/80 text-xs text-sysMuted hover:text-sysText rounded-lg border border-sysBorder"
          >
            Reset Filters
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <input
            type="text"
            placeholder="Filter by hostname..."
            value={hostnameFilter}
            onChange={(e) => setHostnameFilter(e.target.value)}
            className="px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText placeholder:text-sysMuted focus:outline-none focus:border-sysAccent"
          />

          <select
            value={machineFilter}
            onChange={(e) => setMachineFilter(e.target.value)}
            className="px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText focus:outline-none focus:border-sysAccent"
          >
            <option value="all">All Machine IDs</option>
            {machines.map((m) => (
              <option key={m.machineId} value={m.machineId}>
                {m.hostname} ({m.machineId})
              </option>
            ))}
          </select>

          <select
            value={osFilter}
            onChange={(e) => setOsFilter(e.target.value)}
            className="px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText focus:outline-none focus:border-sysAccent"
          >
            <option value="all">All Operating Systems</option>
            <option value="macOS">macOS</option>
            <option value="Windows">Windows</option>
            <option value="Linux">Linux</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText focus:outline-none focus:border-sysAccent"
          >
            <option value="all">All Alert Types</option>
            <option value="DISK_CRITICAL">DISK_CRITICAL</option>
            <option value="DISK_WARNING">DISK_WARNING</option>
            <option value="RAM_CRITICAL">RAM_CRITICAL</option>
            <option value="RAM_WARNING">RAM_WARNING</option>
            <option value="CPU_CRITICAL">CPU_CRITICAL</option>
            <option value="CPU_WARNING">CPU_WARNING</option>
            <option value="AGENT_OFFLINE">AGENT_OFFLINE</option>
            <option value="LOG_CRITICAL_EVENT">LOG_CRITICAL_EVENT</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText focus:outline-none focus:border-sysAccent"
          >
            <option value="all">All Statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="ACKNOWLEDGED">ACKNOWLEDGED</option>
            <option value="RESOLVED">RESOLVED</option>
          </select>

          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText focus:outline-none focus:border-sysAccent"
          >
            <option value="all">All Severities</option>
            <option value="CRITICAL">CRITICAL</option>
            <option value="WARNING">WARNING</option>
            <option value="INFO">INFO</option>
          </select>

          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            title="Start date"
            className="px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText focus:outline-none focus:border-sysAccent"
          />

          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            title="End date"
            className="px-3 py-2 bg-sysSecondary/50 border border-sysBorder rounded-lg text-xs text-sysText focus:outline-none focus:border-sysAccent"
          />
        </div>
      </div>

      {/* Error / Loading states */}
      {fetchError && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-400">
          {fetchError}
        </div>
      )}

      {/* Alerts List */}
      <div className="space-y-3">
        {isLoading && alertsList.length === 0 ? (
          <div className="bg-sysCard border border-sysBorder rounded-2xl p-12 text-center text-sysMuted text-xs flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-sysAccent" />
            <span>Loading alerts...</span>
          </div>
        ) : alertsList.length === 0 ? (
          <div className="bg-sysCard border border-sysBorder rounded-2xl p-12 text-center text-sysMuted">
            <ShieldCheck className="w-10 h-10 text-sysHealthy mx-auto mb-3 opacity-80" />
            <h3 className="text-sm font-semibold text-sysText">No alerts found</h3>
            <p className="text-xs text-sysMuted mt-1">All monitoring thresholds within safe bounds.</p>
          </div>
        ) : (
          alertsList.map((alert) => (
            <div
              key={alert._id}
              className="bg-sysCard border border-sysBorder hover:border-sysBorder/80 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all shadow-sm"
            >
              <div className="flex items-start gap-4">
                <div
                  className={`p-2.5 rounded-xl border shrink-0 ${
                    alert.severity === 'CRITICAL'
                      ? 'bg-sysCritical/10 text-sysCritical border-sysCritical/20'
                      : alert.severity === 'WARNING'
                      ? 'bg-sysWarning/10 text-sysWarning border-sysWarning/20'
                      : 'bg-sysAccent/10 text-sysAccent border-sysAccent/20'
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-sysText">{alert.type}</span>
                    <Badge variant={alert.severity} size="xs">
                      {alert.severity}
                    </Badge>
                    <Badge variant={alert.status} size="xs">
                      {alert.status}
                    </Badge>
                    {(alert.mount || alert.metadata?.mount) && (
                      <span className="px-2 py-0.5 rounded bg-sysSecondary border border-sysBorder font-mono text-[11px] text-sysAccent">
                        {alert.mount || alert.metadata.mount}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-sysMuted max-w-2xl">{alert.message}</p>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-sysMuted font-mono pt-1">
                    <span>
                      Machine: <strong className="text-sysAccent">{alert.hostname || 'Unknown Machine'}</strong>
                    </span>
                    <span>•</span>
                    <span>ID: {alert.machineId}</span>
                    <span>•</span>
                    <span>OS: {alert.operatingSystem || 'Unknown'}</span>
                    {typeof (alert.metadata?.diskUsage ?? alert.metadata?.cpuUsage ?? alert.metadata?.ramUsage) === 'number' && (
                      <>
                        <span>•</span>
                        <span>
                          Value: {(alert.metadata?.diskUsage ?? alert.metadata?.cpuUsage ?? alert.metadata?.ramUsage).toFixed(1)}%
                          {alert.severity === 'CRITICAL' && alert.metadata?.criticalThreshold
                            ? ` (Threshold: ${alert.metadata.criticalThreshold}%)`
                            : alert.metadata?.warningThreshold
                              ? ` (Threshold: ${alert.metadata.warningThreshold}%)`
                              : ''}
                        </span>
                      </>
                    )}
                    <span>•</span>
                    <span>Created: {new Date(alert.createdAt).toLocaleString()}</span>
                    {alert.acknowledgedBy && (
                      <>
                        <span>•</span>
                        <span>Ack By: {alert.acknowledgedBy}</span>
                      </>
                    )}
                    {alert.resolvedBy && (
                      <>
                        <span>•</span>
                        <span>Resolved By: {alert.resolvedBy}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 self-end sm:self-center border-t sm:border-t-0 pt-3 sm:pt-0 border-sysBorder w-full sm:w-auto justify-end">
                <button
                  onClick={() => setSelectedAlert(alert)}
                  className="px-3 py-1.5 rounded-lg bg-sysSecondary hover:bg-sysSecondary/80 text-xs text-sysText border border-sysBorder flex items-center gap-1.5 transition-colors"
                >
                  <Eye className="w-3.5 h-3.5 text-sysMuted" />
                  <span>Inspect</span>
                </button>

                {isAdmin && alert.status === 'ACTIVE' && (
                  <button
                    disabled={actionLoadingId === alert._id}
                    onClick={() => handleAcknowledge(alert._id)}
                    className="px-3 py-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30 text-xs font-medium transition-colors disabled:opacity-50"
                  >
                    Acknowledge
                  </button>
                )}

                {isAdmin && ['ACTIVE', 'ACKNOWLEDGED'].includes(alert.status) && (
                  <button
                    disabled={actionLoadingId === alert._id}
                    onClick={() => handleResolve(alert._id)}
                    className="px-3 py-1.5 rounded-lg bg-sysHealthy/10 hover:bg-sysHealthy/20 text-sysHealthy border border-sysHealthy/30 text-xs font-medium transition-colors disabled:opacity-50"
                  >
                    Resolve
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Inspect Modal */}
      <Modal
        isOpen={!!selectedAlert}
        onClose={() => setSelectedAlert(null)}
        title={`Alert Details: ${selectedAlert?.type || ''}`}
      >
        {selectedAlert && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-sysSecondary/40 rounded-xl border border-sysBorder">
                <span className="text-[11px] text-sysMuted block mb-1">Status</span>
                <Badge variant={selectedAlert.status}>{selectedAlert.status}</Badge>
              </div>
              <div className="p-3 bg-sysSecondary/40 rounded-xl border border-sysBorder">
                <span className="text-[11px] text-sysMuted block mb-1">Severity</span>
                <Badge variant={selectedAlert.severity}>{selectedAlert.severity}</Badge>
              </div>
            </div>

            <div>
              <span className="text-xs font-semibold text-sysMuted block mb-1">Incident Message</span>
              <p className="p-3 bg-sysSecondary/50 border border-sysBorder rounded-xl text-xs text-sysText">
                {selectedAlert.message}
              </p>
            </div>

            {selectedAlert.metadata && Object.keys(selectedAlert.metadata).length > 0 && (
              <div>
                <span className="text-xs font-semibold text-sysMuted block mb-1">Trigger Telemetry Payload</span>
                <pre className="p-3 bg-sysDark rounded-xl border border-sysBorder font-mono text-xs text-sysAccent overflow-x-auto">
                  {JSON.stringify(selectedAlert.metadata, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
