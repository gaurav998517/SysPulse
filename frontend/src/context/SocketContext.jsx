import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';

const SocketContext = createContext(null);

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5001';
const MAX_LIVE_LOGS = 100;
const MAX_PAUSED_BUFFER = 200;

export const SocketProvider = ({ children }) => {
  const { token, isAuthenticated } = useAuth();

  const [socket, setSocket] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isStale, setIsStale] = useState(false);
  const [latestMetric, setLatestMetric] = useState(null);
  const [metricHistory, setMetricHistory] = useState([]);
  const [liveLogs, setLiveLogs] = useState([]);
  const [pausedBufferCount, setPausedBufferCount] = useState(0);
  const [isLogsPaused, setIsLogsPaused] = useState(false);
  const [lastLogReceivedAt, setLastLogReceivedAt] = useState(null);
  const [selectedLogMachine, setSelectedLogMachine] = useState('all');

  const [machineStatus, setMachineStatus] = useState({
    status: 'OFFLINE',
    hostname: 'Connecting...',
    lastHeartbeat: null,
  });
  const [alerts, setAlerts] = useState([]);
  const [lastCommandUpdate, setLastCommandUpdate] = useState(null);

  const isPausedRef = useRef(false);
  const pausedBufferRef = useRef([]);
  const selectedMachineRef = useRef('all');
  const socketRef = useRef(null);

  useEffect(() => {
    isPausedRef.current = isLogsPaused;
  }, [isLogsPaused]);

  useEffect(() => {
    selectedMachineRef.current = selectedLogMachine;
    if (socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('subscribe-machine', selectedLogMachine || 'all');
    }
  }, [selectedLogMachine]);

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
      // Restore machine subscription on connect / reconnect
      s.emit('subscribe-machine', selectedMachineRef.current || 'all');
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

    // 1. Live Metrics
    s.on('new-metrics', (metric) => {
      setIsStale(false);
      setLatestMetric(metric);
      setMetricHistory((prev) => [...prev, metric].slice(-20));
      setMachineStatus((prev) => ({
        ...prev,
        status: 'ONLINE',
        lastHeartbeat: metric.timestamp,
      }));
    });

    // 2. Standardized 'log:new' event with Pause buffer & deduplication
    const handleNewLog = (logEntry) => {
      if (!logEntry) return;
      setLastLogReceivedAt(new Date().toISOString());

      if (isPausedRef.current) {
        const buf = pausedBufferRef.current;
        if (!buf.some((x) => x._id && x._id === logEntry._id)) {
          buf.push(logEntry);
          if (buf.length > MAX_PAUSED_BUFFER) {
            buf.shift();
          }
          setPausedBufferCount(buf.length);
        }
        return;
      }

      setLiveLogs((prev) => {
        if (logEntry._id && prev.some((x) => x._id === logEntry._id)) {
          return prev;
        }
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

    // 4. Machine Status
    s.on('machine-status', (status) => {
      setMachineStatus(status);
      if (status.status === 'OFFLINE') {
        setIsStale(true);
        setLatestMetric(null);
      }
    });

    s.on('machine-removed', ({ machineId }) => {
      setMachineStatus((prev) =>
        prev?.machineId === machineId
          ? { status: 'OFFLINE', hostname: 'No Agent Connected', operatingSystem: 'Unknown', lastHeartbeat: null }
          : prev
      );
      setLatestMetric((prev) => (prev?.machineId === machineId ? null : prev));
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

  const pauseLogStream = () => {
    setIsLogsPaused(true);
  };

  const resumeLogStream = () => {
    const buffered = pausedBufferRef.current.splice(0);
    setPausedBufferCount(0);
    setIsLogsPaused(false);

    if (buffered.length > 0) {
      // Sort buffered logs chronologically (oldest -> newest) before prepending newest-first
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

  return (
    <SocketContext.Provider
      value={{
        socket,
        isConnected,
        isStale,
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
