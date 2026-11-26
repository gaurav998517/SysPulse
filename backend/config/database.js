const mongoose = require('mongoose');

let isConnected = false;
let retryTimer = null;

const connectDB = async () => {
  const uri = process.env.MONGODB_URI;

  if (!uri || uri.includes('your_username')) {
    console.warn('\n[Database Warning] MONGODB_URI is not configured properly in .env');
    console.warn('Current URI:', uri || '(none)');
    return false;
  }

  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
    });
    isConnected = true;
    if (retryTimer) {
      clearInterval(retryTimer);
      retryTimer = null;
    }
    console.log(`[Database] MongoDB Connected Successfully: ${conn.connection.host}`);
    return true;
  } catch (error) {
    console.error(`[Database Error] Connection failed: ${error.message}`);
    isConnected = false;

    // Auto-retry connection in background
    if (!retryTimer) {
      retryTimer = setInterval(async () => {
        console.log('[Database] Retrying MongoDB connection...');
        const success = await connectDB();
        if (success) {
          try {
            const { seedUsers } = require('../scripts/seed');
            await seedUsers();
          } catch (e) {}
        }
      }, 5000);
    }

    return false;
  }
};

mongoose.connection.on('disconnected', () => {
  isConnected = false;
  console.warn('[Database] MongoDB connection lost.');
});

mongoose.connection.on('reconnected', () => {
  isConnected = true;
  console.log('[Database] MongoDB reconnected.');
});

const getDBStatus = () => {
  const state = mongoose.connection.readyState;
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return {
    state: states[state] || 'unknown',
    isConnected: state === 1,
  };
};

module.exports = { connectDB, getDBStatus };
