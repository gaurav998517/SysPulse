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
  osVersion: {
    type: String,
    default: '',
  },
  ipAddress: {
    type: String,
    default: '',
  },
  agentVersion: {
    type: String,
    default: '1.0.0',
  },
  apiKeyHash: {
    type: String,
    default: null,
    select: false,
  },
  enrolledBy: {
    type: String,
    default: null,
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
  agentDiagnostics: {
    collectorRunning: { type: Boolean, default: false },
    lastCollectionTime: { type: Date, default: null },
    collectorError: { type: String, default: null },
    lastSuccessfulUpload: { type: Date, default: null },
    lastUploadError: { type: String, default: null },
    queueSize: { type: Number, default: 0 },
    failedUploads: { type: Number, default: 0 },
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
