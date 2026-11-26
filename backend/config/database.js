const mongoose = require('mongoose');

let isConnected = false;
let retryTimer = null;
let retryDelayMs = 1000; // exponential backoff starting at 1s
const MAX_RETRY_DELAY_MS = 30000; // cap at 30s

const connectDB = async () => {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    console.error('[Database Error] MONGODB_URI is not set.');
    return false;
  }

  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
    });

    isConnected = true;
    retryDelayMs = 1000; // reset backoff on success

    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }

    console.log(`[Database] MongoDB connected: ${conn.connection.host}`);
    return true;
  } catch (error) {
    isConnected = false;
    console.error(`[Database Error] Connection failed: ${error.message}`);
    scheduleRetry();
    return false;
  }
};

const scheduleRetry = () => {
  if (retryTimer) return; // already scheduled

  console.log(`[Database] Retrying connection in ${retryDelayMs / 1000}s...`);
  retryTimer = setTimeout(async () => {
    retryTimer = null;
    const success = await connectDB();
    if (success) {
      // Re-seed users and load thresholds after reconnect
      try {
        const { seedUsers } = require('../scripts/seed');
        await seedUsers();
      } catch (e) { /* suppress */ }
      try {
        const { loadThresholdsFromDB } = require('../services/alert.service');
        await loadThresholdsFromDB();
      } catch (e) { /* suppress */ }
    }
  }, retryDelayMs);

  // Exponential backoff with jitter
  retryDelayMs = Math.min(retryDelayMs * 2, MAX_RETRY_DELAY_MS);
  // Add up to 10% jitter to avoid thundering herd
  retryDelayMs = Math.floor(retryDelayMs * (1 + Math.random() * 0.1));
};

mongoose.connection.on('disconnected', () => {
  isConnected = false;
  console.warn('[Database] MongoDB disconnected. Scheduling reconnect...');
  scheduleRetry();
});

mongoose.connection.on('reconnected', () => {
  isConnected = true;
  retryDelayMs = 1000;
  console.log('[Database] MongoDB reconnected.');
});

const getDBStatus = () => {
  const state = mongoose.connection.readyState;
  const states = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  return {
    state: states[state] || 'unknown',
    isConnected: state === 1,
  };
};

module.exports = { connectDB, getDBStatus };
