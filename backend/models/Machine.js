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
    default: 'Windows',
  },
  systemInfo: {
    cpuModel: String,
    cores: Number,
    totalMemory: Number,
    platform: String,
    arch: String,
    release: String,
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

module.exports = mongoose.model('Machine', machineSchema);
