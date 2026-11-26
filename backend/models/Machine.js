const mongoose = require('mongoose');

const machineSchema = new mongoose.Schema({
  machineId: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  hostname: {
    type: String,
    required: true,
  },
  operatingSystem: {
    type: String,
    default: 'Unknown', // Set by agent from actual OS detection
  },
  systemInfo: {
    cpuModel: String,
    cores: Number,
    totalMemory: Number,
    platform: String,
    arch: String,
    release: String,
    distro: String,
  },
  status: {
    type: String,
    enum: ['ONLINE', 'OFFLINE', 'WARNING'],
    default: 'OFFLINE',
  },
  lastHeartbeat: {
    type: Date,
    default: Date.now,
  },
  registeredAt: {
    type: Date,
    default: Date.now,
  },
});

machineSchema.index({ status: 1, lastHeartbeat: -1 });

module.exports = mongoose.model('Machine', machineSchema);
