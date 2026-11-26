const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
// Also load root .env as fallback if present
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const http = require('http');
const express = require('express');
const cors = require('cors');
const { connectDB, getDBStatus } = require('./config/database');
const { initSocket } = require('./sockets/socket');
const { checkMachineStatusTimeouts } = require('./services/agent.service');
const { seedUsers } = require('./scripts/seed');

// Import routes
const authRoutes = require('./routes/auth.routes');
const metricsRoutes = require('./routes/metrics.routes');
const logsRoutes = require('./routes/logs.routes');
const machinesRoutes = require('./routes/machines.routes');
const agentRoutes = require('./routes/agent.routes');
const alertsRoutes = require('./routes/alerts.routes');
const commandsRoutes = require('./routes/commands.routes');
const settingsRoutes = require('./routes/settings.routes');

const app = express();
const server = http.createServer(app);

// CORS configuration
const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim())
  : ['http://localhost:5173', 'http://127.0.0.1:5173'];

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (like mobile apps, curl, agent)
      if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
        return callback(null, true);
      }
      return callback(null, true); // Dev-friendly fallback
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// Initialize Socket.io
initSocket(server, allowedOrigins);

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/metrics', metricsRoutes);
app.use('/api/logs', logsRoutes);
app.use('/api/machines', machinesRoutes);
app.use('/api/agent', agentRoutes);
app.use('/api/alerts', alertsRoutes);
app.use('/api/commands', commandsRoutes);
app.use('/api/settings', settingsRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  const dbStatus = getDBStatus();
  res.status(200).json({
    success: true,
    name: 'SysPulse Centralized Logging & System Health Monitoring API',
    version: '1.0.0',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    database: dbStatus,
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `API endpoint not found: ${req.method} ${req.originalUrl}`,
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('[Global Error]', err.stack || err.message);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error',
  });
});

const PORT = process.env.PORT || 5000;

// Periodic machine offline checker (every 10 seconds)
setInterval(() => {
  checkMachineStatusTimeouts();
}, 10000);

const startServer = async () => {
  server.listen(PORT, () => {
    console.log(`\n======================================================`);
    console.log(`  SysPulse Backend Server running on port ${PORT}`);
    console.log(`  Health Check: http://localhost:${PORT}/api/health`);
    console.log(`======================================================\n`);
  });

  const dbConnected = await connectDB();
  if (dbConnected) {
    await seedUsers();
  }
};

startServer();

module.exports = { app, server };
