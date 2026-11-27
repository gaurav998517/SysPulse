import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';
import api from '../services/api';

const SocketContext = createContext(null);

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5001';
const MAX_LIVE_LOGS = 100;
const MAX_PAUSED_BUFFER = 200;

export const SocketProvider = ({ children }) => {
  const { token, isAuthenticated } = useAuth();

  const [socket, setSocket] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isStale, setIsStale] = useState(false);

  // Global machine registry & active machine selection
  const [machines, setMachines] = useState([]);
  const [isMachinesLoading, setIsMachinesLoading] = useState(false);
  const [activeMachineId, setActiveMachineId] = useState('');
  const [metricsByMachine, setMetricsByMachine] = useState({});
  const [historyByMachine, setHistoryByMachine] = useState({});
  const lastRefreshRef = useRef(0);

  const [liveLogs, setLiveLogs] = useState([]);
  const [pausedBufferCount, setPausedBufferCount] = useState(0);
  const [isLogsPaused, setIsLogsPaused] = useState(false);
  const [lastLogReceivedAt, setLastLogReceivedAt] = useState(null);
  const [selectedLogMachine, setSelectedLogMachine] = useState('all');

  const [alerts, setAlerts] = useState([]);
  const [lastCommandUpdate, setLastCommandUpdate] = useState(null);

  const isPausedRef = useRef(false);
  const pausedBufferRef = useRef([]);
  const selectedLogMachineRef = useRef('all');
  const socketRef = useRef(null);

  useEffect(() => {
    isPausedRef.current = isLogsPaused;
  }, [isLogsPaused]);

  useEffect(() => {
    selectedLogMachineRef.current = selectedLogMachine;
    if (socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('subscribe-machine', selectedLogMachine || 'all');
    }
  }, [selectedLogMachine]);

  const refreshMachines = useCallback(async () => {
    if (!isAuthenticated) return;
    setIsMachinesLoading(true);
    try {
      const res = await api.get('/machines?limit=100');
      if (res.data?.success) {
        const list = res.data.data || [];
        setMachines(list);
        setActiveMachineId((prev) => {
          const current = list.find((m) => m.machineId === prev);
          if (current && current.status === 'ONLINE') return current.machineId;
          const firstOnline = list.find((m) => m.status === 'ONLINE');
          if (firstOnline) return firstOnline.machineId;
          return current ? current.machineId : (list[0]?.machineId || '');
        });
      }
    } catch (err) {
      // ignore
    } finally {
      setIsMachinesLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      refreshMachines();
    } else {
      setMachines([]);
      setActiveMachineId('');
    }
  }, [isAuthenticated, refreshMachines]);

  useEffect(() => {
    if (!isAuthenticated || !token) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
        setSocket(null);
        setIsConnected(false);
      }
      return;
    }

    const s = io(SOCKET_URL, {
      transports: ['polling', 'websocket'],
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      timeout: 10000,
      auth: { token },
    });

    socketRef.current = s;
    setSocket(s);

    s.on('connect', () => {
      setIsConnected(true);
      setIsStale(false);
      s.emit('subscribe-machine', selectedLogMachineRef.current || 'all');
      console.log('[Socket.IO] Connected to backend.');
    });

    s.on('disconnect', (reason) => {
      setIsConnected(false);
      setIsStale(true);
      console.log(`[Socket.IO] Disconnected: ${reason}`);
    });

    s.on('connect_error', (err) => {
      console.error(`[Socket.IO] Connection error: ${err.message}`);
      setIsConnected(false);
    });

    // 1. Live Metrics — stored per machineId so machines never mix
    // Never mark a machine ONLINE merely because metrics arrived; resolve missing machine metadata via refreshMachines()
    s.on('new-metrics', (metric) => {
      if (!metric?.machineId) return;
      setIsStale(false);
      setMetricsByMachine((prev) => ({ ...prev, [metric.machineId]: metric }));
      setHistoryByMachine((prev) => ({
        ...prev,
        [metric.machineId]: [...(prev[metric.machineId] || []), metric].slice(-20),
      }));
      setMachines((prev) => {
        const known = prev.find((m) => m.machineId === metric.machineId);
        if (!known || !known.systemInfo?.cores) {
          const now = Date.now();
          if (now - lastRefreshRef.current > 2000) {
            lastRefreshRef.current = now;
            refreshMachines();
          }
        }
        return prev;
      });
    });

    // 2. Standardized 'log:new' event
    const handleNewLog = (logEntry) => {
      if (!logEntry) return;
      setLastLogReceivedAt(new Date().toISOString());

      if (isPausedRef.current) {
        const buf = pausedBufferRef.current;
        if (!buf.some((x) => x._id && x._id === logEntry._id)) {
          buf.push(logEntry);
          if (buf.length > MAX_PAUSED_BUFFER) buf.shift();
          setPausedBufferCount(buf.length);
        }
        return;
      }

      setLiveLogs((prev) => {
        if (logEntry._id && prev.some((x) => x._id === logEntry._id)) return prev;
        return [logEntry, ...prev].slice(0, MAX_LIVE_LOGS);
      });
    };

    s.on('log:new', handleNewLog);

    // 3. Alerts
    s.on('new-alert', (alert) => {
      setAlerts((prev) => [alert, ...prev.filter((a) => a._id !== alert._id)]);
    });

    s.on('alert-updated', (updatedAlert) => {
      setAlerts((prev) => {
        const exists = prev.some((a) => a._id === updatedAlert._id);
        if (exists) {
          return prev.map((a) => (a._id === updatedAlert._id ? updatedAlert : a));
        }
        return [updatedAlert, ...prev];
      });
    });

    // 4. Machine Registry & Status updates
    const upsertMachineInList = (incoming) => {
      if (!incoming?.machineId) return;
      setMachines((prev) => {
        const idx = prev.findIndex((m) => m.machineId === incoming.machineId);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = { ...next[idx], ...incoming };
          return next;
        }
        return [incoming, ...prev];
      });
      setActiveMachineId((prev) => prev || incoming.machineId);
    };

    s.on('machine-registered', upsertMachineInList);
    s.on('machine-status', (status) => {
      upsertMachineInList(status);
      if (status.status === 'OFFLINE') {
        setMetricsByMachine((prev) => {
          const next = { ...prev };
          delete next[status.machineId];
          return next;
        });
      }
    });

    s.on('machine-removed', ({ machineId }) => {
      setMachines((prev) => prev.filter((m) => m.machineId !== machineId));
      setActiveMachineId((prev) => (prev === machineId ? '' : prev));
    });

    // 5. Command updates
    s.on('command-updated', (cmd) => {
      setLastCommandUpdate(cmd);
    });

    return () => {
      s.off('log:new', handleNewLog);
      s.disconnect();
      socketRef.current = null;
    };
  }, [isAuthenticated, token]);

  const pauseLogStream = () => setIsLogsPaused(true);

  const resumeLogStream = () => {
    const buffered = pausedBufferRef.current.splice(0);
    setPausedBufferCount(0);
    setIsLogsPaused(false);

    if (buffered.length > 0) {
      buffered.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
      setLiveLogs((prev) => {
        const seen = new Set(prev.map((x) => x._id).filter(Boolean));
        const merged = [...prev];
        for (const item of buffered) {
          if (!item._id || !seen.has(item._id)) {
            if (item._id) seen.add(item._id);
            merged.unshift(item);
          }
        }
        return merged.slice(0, MAX_LIVE_LOGS);
      });
    }
  };

  const clearLiveLogs = () => {
    setLiveLogs([]);
    pausedBufferRef.current = [];
    setPausedBufferCount(0);
  };

  // Machine-scoped derived views for Overview & Performance
  const activeMachine = machines.find((m) => m.machineId === activeMachineId) || null;
  const machineStatus = activeMachine || {
    status: 'OFFLINE',
    hostname: isMachinesLoading ? 'Loading machine details...' : 'No Agent Registered',
    operatingSystem: 'Unknown',
    lastHeartbeat: null,
  };
  const latestMetric = activeMachineId ? (metricsByMachine[activeMachineId] || null) : null;
  const metricHistory = activeMachineId ? (historyByMachine[activeMachineId] || []) : [];

  return (
    <SocketContext.Provider
      value={{
        socket,
        isConnected,
        isStale,
        machines,
        isMachinesLoading,
        refreshMachines,
        activeMachineId,
        setActiveMachineId,
        activeMachine,
        latestMetric,
        metricHistory,
        liveLogs,
        isLogsPaused,
        pausedBufferCount,
        lastLogReceivedAt,
        selectedLogMachine,
        setSelectedLogMachine,
        pauseLogStream,
        resumeLogStream,
        machineStatus,
        alerts,
        lastCommandUpdate,
        clearLiveLogs,
      }}
    >
      {children}
    </SocketContext.Provider>
  );
};

export const useSocket = () => useContext(SocketContext);
