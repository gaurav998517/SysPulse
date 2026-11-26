const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

// ─── Startup environment validation ───────────────────────────────────────────
const REQUIRED_ENV = ['MONGODB_URI', 'JWT_SECRET', 'AGENT_API_KEY'];
const missingEnv = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missingEnv.length > 0) {
  console.error(`\n[Startup Error] Missing required environment variables: ${missingEnv.join(', ')}`);
  console.error('  Copy backend/.env.example to backend/.env and fill in the values.\n');
  process.exit(1);
}

const http = require('http');
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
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

// ─── CORS — strict allowlist ───────────────────────────────────────────────────
const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim())
  : ['http://localhost:5173', 'http://127.0.0.1:5173'];

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (mobile apps, curl, the agent itself)
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error(`CORS: Origin '${origin}' is not permitted`));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// ─── Global rate limiter (generous baseline, tighter limits on specific routes) ─
const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please slow down.' },
});
app.use(globalLimiter);

// ─── Initialize Socket.IO ──────────────────────────────────────────────────────
initSocket(server, allowedOrigins);

// ─── Mount API routes ──────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/metrics', metricsRoutes);
app.use('/api/logs', logsRoutes);
app.use('/api/machines', machinesRoutes);
app.use('/api/agent', agentRoutes);
app.use('/api/alerts', alertsRoutes);
app.use('/api/commands', commandsRoutes);
app.use('/api/settings', settingsRoutes);

// ─── Health check ──────────────────────────────────────────────────────────────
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

// ─── 404 handler ───────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `API endpoint not found: ${req.method} ${req.originalUrl}`,
  });
});

// ─── Global error handler (no stack traces to client) ─────────────────────────
app.use((err, req, res, next) => {
  const status = err.status || 500;
  // CORS errors should be 403
  if (err.message && err.message.startsWith('CORS:')) {
    return res.status(403).json({ success: false, message: err.message });
  }
  console.error('[Global Error]', err.stack || err.message);
  res.status(status).json({
    success: false,
    message: status === 500 ? 'Internal server error' : err.message,
  });
});

const PORT = process.env.PORT || 5001;

// ─── Graceful shutdown ─────────────────────────────────────────────────────────
let statusCheckInterval = null;

const shutdown = async (signal) => {
  console.log(`\n[Shutdown] Received ${signal}. Gracefully shutting down...`);
  if (statusCheckInterval) clearInterval(statusCheckInterval);
  server.close(async () => {
    console.log('[Shutdown] HTTP server closed.');
    try {
      const mongoose = require('mongoose');
      await mongoose.disconnect();
      console.log('[Shutdown] MongoDB disconnected.');
    } catch (e) {
      // ignore
    }
    process.exit(0);
  });
  // Force exit after 10s if connections hang
  setTimeout(() => process.exit(1), 10000);
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// ─── Start server: DB first, then HTTP ────────────────────────────────────────
const startServer = async () => {
  console.log('\n======================================================');
  console.log('  SysPulse Backend — Starting up...');
  console.log('======================================================\n');

  // 1. Connect to database before accepting any traffic
  const dbConnected = await connectDB();
  if (!dbConnected) {
    console.warn('[Startup] Database not connected yet — server will start but DB operations will queue until connection.');
  } else {
    await seedUsers();

    // Load persisted alert thresholds from DB
    try {
      const { loadThresholdsFromDB } = require('./services/alert.service');
      await loadThresholdsFromDB();
    } catch (e) {
      console.warn('[Startup] Could not load alert thresholds from DB:', e.message);
    }
  }

  // 2. Start HTTP server
  server.listen(PORT, () => {
    console.log(`\n======================================================`);
    console.log(`  SysPulse Backend running on port ${PORT}`);
    console.log(`  Health Check: http://localhost:${PORT}/api/health`);
    console.log(`  Allowed origins: ${allowedOrigins.join(', ')}`);
    console.log(`======================================================\n`);
  });

  // 3. Periodic machine offline checker (every 10s) — started after DB is ready
  statusCheckInterval = setInterval(() => {
    checkMachineStatusTimeouts();
  }, 10000);
};

startServer();

module.exports = { app, server };
