const mongoose = require('mongoose');

const driveSchema = new mongoose.Schema({
  fs: String,
  mount: String,
  type: String,
  role: String,
  size: Number,
  used: Number,
  available: Number,
  usePercent: Number,
}, { _id: false });

const metricSchema = new mongoose.Schema({
  machineId: {
    type: String,
    required: true,
    index: true,
  },
  cpuUsage: {
    type: Number,
    default: null,
    min: 0,
    max: 100,
  },
  cpuCores: [{
    core: Number,
    usage: Number,
  }],
  ramUsage: {
    type: Number,
    default: null,
    min: 0,
    max: 100,
  },
  ramUsed: {
    type: Number,
    default: null,
  },
  ramTotal: {
    type: Number,
    default: null,
  },
  diskUsage: {
    type: Number,
    default: null,
    min: 0,
    max: 100,
  },
  diskDrives: [driveSchema],
  diskReadBytes: {
    type: Number,
    default: 0,
  },
  diskWriteBytes: {
    type: Number,
    default: 0,
  },
  diskReadRate: {
    type: Number,
    default: 0,
  },
  diskWriteRate: {
    type: Number,
    default: 0,
  },
  networkSentBytes: {
    type: Number,
    default: 0,
  },
  networkReceivedBytes: {
    type: Number,
    default: 0,
  },
  networkSentRate: {
    type: Number,
    default: 0,
  },
  networkReceivedRate: {
    type: Number,
    default: 0,
  },
  networkLatency: {
    type: Number,
    default: 0,
  },
  uptime: {
    type: Number,
    required: true,
  },
  timestamp: {
    type: Date,
    default: Date.now,
    expires: 604800, // 7-day TTL index
  },
});

metricSchema.index({ machineId: 1, timestamp: -1 });

module.exports = mongoose.model('Metric', metricSchema);
