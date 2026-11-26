import React, { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';

const SocketContext = createContext(null);

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';

export const SocketProvider = ({ children }) => {
  const [socket, setSocket] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [latestMetric, setLatestMetric] = useState(null);
  const [metricHistory, setMetricHistory] = useState([]); // Sliding window of 20 readings
  const [liveLogs, setLiveLogs] = useState([]); // Capped at 100 entries
  const [machineStatus, setMachineStatus] = useState({
    status: 'OFFLINE',
    hostname: 'Connecting...',
    lastHeartbeat: null,
  });
  const [alerts, setAlerts] = useState([]);
  const [lastCommandUpdate, setLastCommandUpdate] = useState(null);

  useEffect(() => {
    const s = io(SOCKET_URL, {
      transports: ['polling', 'websocket'],
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 10000,
    });

    s.on('connect', () => {
      setIsConnected(true);
    });

    s.on('disconnect', () => {
      setIsConnected(false);
    });

    // 1. Live Metrics
    s.on('new-metrics', (metric) => {
      setLatestMetric(metric);
      setMetricHistory((prev) => {
        const next = [...prev, metric];
        return next.slice(-20); // Keep last 20 readings for real-time charts
      });
      // Also update machine status to ONLINE if not already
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
    });

    // 5. Commands
    s.on('command-updated', (cmd) => {
      setLastCommandUpdate(cmd);
    });

    setSocket(s);

    return () => {
      s.disconnect();
    };
  }, []);

  const clearLiveLogs = () => setLiveLogs([]);

  return (
    <SocketContext.Provider
      value={{
        socket,
        isConnected,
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
