require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

const seedUsers = async () => {
  try {
    if (mongoose.connection.readyState !== 1) {
      console.log('[Seed] Skipping seed — database not connected.');
      return;
    }

    // Passwords are read from environment variables.
    // .env.example documents the defaults; production deployments must set unique passwords.
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@SysPulse2026';
    const viewerPassword = process.env.VIEWER_PASSWORD || 'Viewer@SysPulse2026';

    if (!process.env.ADMIN_PASSWORD) {
      console.warn('[Seed] ADMIN_PASSWORD not set in .env — using default development password. Change this for production!');
    }

    const adminHash = await bcrypt.hash(adminPassword, 12);
    const viewerHash = await bcrypt.hash(viewerPassword, 12);

    const users = [
      {
        username: 'admin',
        email: 'admin@syspulse.local',
        passwordHash: adminHash,
        role: 'admin',
      },
      {
        username: 'viewer',
        email: 'viewer@syspulse.local',
        passwordHash: viewerHash,
        role: 'viewer',
      },
    ];

    for (const u of users) {
      const existing = await User.findOne({ username: u.username });
      if (!existing) {
        await User.create(u);
        console.log(`[Seed] Created user: ${u.username} (${u.role})`);
      } else {
        console.log(`[Seed] User already exists: ${u.username}`);
      }
    }

    console.log('[Seed] Database initialization complete.');
  } catch (error) {
    console.error('[Seed Error]:', error.message);
  } finally {
    if (require.main === module && mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

if (require.main === module) {
  // When run directly: node scripts/seed.js
  const { connectDB } = require('../config/database');
  connectDB().then(() => seedUsers()).then(() => process.exit(0));
}

module.exports = { seedUsers };
