import React, { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';

const SocketContext = createContext(null);

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5001';

export const SocketProvider = ({ children }) => {
  const { token, isAuthenticated } = useAuth();

  const [socket, setSocket] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isStale, setIsStale] = useState(false); // true when disconnected with old data
  const [latestMetric, setLatestMetric] = useState(null);
  const [metricHistory, setMetricHistory] = useState([]); // Sliding window of 20 readings
  const [liveLogs, setLiveLogs] = useState([]);            // Capped at 100 entries
  const [machineStatus, setMachineStatus] = useState({
    status: 'OFFLINE',
    hostname: 'Connecting...',
    lastHeartbeat: null,
  });
  const [alerts, setAlerts] = useState([]);
  const [lastCommandUpdate, setLastCommandUpdate] = useState(null);

  useEffect(() => {
    // Only create a socket connection when the user is authenticated
    if (!isAuthenticated || !token) {
      // If we had a socket before (e.g. token expired), disconnect it
      if (socket) {
        socket.disconnect();
        setSocket(null);
        setIsConnected(false);
      }
      return;
    }

    // Create socket with JWT auth token
    const s = io(SOCKET_URL, {
      transports: ['polling', 'websocket'],
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      timeout: 10000,
      auth: { token }, // Pass JWT for server-side authentication
    });

    s.on('connect', () => {
      setIsConnected(true);
      setIsStale(false); // Fresh connection — data is live again
      console.log('[Socket.IO] Connected to backend.');
    });

    s.on('disconnect', (reason) => {
      setIsConnected(false);
      // Mark data as stale — don't show old values as live metrics
      if (latestMetric !== null) {
        setIsStale(true);
      }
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
      setMetricHistory((prev) => {
        const next = [...prev, metric];
        return next.slice(-20); // Keep last 20 readings for real-time charts
      });
      setMachineStatus((prev) => ({
        ...prev,
        status: 'ONLINE',
        lastHeartbeat: metric.timestamp,
      }));
    });

    // 2. Live Logs (capped at 100)
    s.on('new-log', (logEntry) => {
      setLiveLogs((prev) => {
        const updated = [logEntry, ...prev];
        return updated.slice(0, 100);
      });
    });

    // 3. Alerts
    s.on('new-alert', (alert) => {
      setAlerts((prev) => [alert, ...prev.filter((a) => a._id !== alert._id)]);
    });

    s.on('alert-updated', (updatedAlert) => {
      setAlerts((prev) =>
        prev.map((a) => (a._id === updatedAlert._id ? updatedAlert : a))
      );
    });

    // 4. Machine Status
    s.on('machine-status', (status) => {
      setMachineStatus(status);
      // If machine just went OFFLINE, mark data as stale
      if (status.status === 'OFFLINE') {
        setIsStale(true);
        setLatestMetric(null);
      }
    });

    // 5. Command updates
    s.on('command-updated', (cmd) => {
      setLastCommandUpdate(cmd);
    });

    setSocket(s);

    return () => {
      s.disconnect();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, token]);

  const clearLiveLogs = () => setLiveLogs([]);

  return (
    <SocketContext.Provider
      value={{
        socket,
        isConnected,
        isStale,
        latestMetric,
        metricHistory,
        liveLogs,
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
