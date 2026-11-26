require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

const seedUsers = async () => {
  try {
    const uri = process.env.MONGODB_URI;
    if (!uri || uri.includes('your_username')) {
      console.log('[Seed] Notice: MONGODB_URI not yet configured in backend/.env. Skipping seed until Atlas URI is provided.');
      return;
    }

    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(uri);
      console.log('[Seed] Connected to MongoDB.');
    }

    const adminHash = await bcrypt.hash('Admin@SysPulse2026', 10);
    const viewerHash = await bcrypt.hash('Viewer@SysPulse2026', 10);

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
  seedUsers().then(() => process.exit(0));
}

module.exports = { seedUsers };
