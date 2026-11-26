const mongoose = require('mongoose');

const logSchema = new mongoose.Schema({
  machineId: {
    type: String,
    required: true,
    index: true,
  },
  source: {
    type: String,
    enum: ['application', 'windows'],
    required: true,
    index: true,
  },
  severity: {
    type: String,
    enum: ['INFO', 'WARNING', 'ERROR', 'CRITICAL'],
    required: true,
    index: true,
  },
  message: {
    type: String,
    required: true,
  },
  eventId: {
    type: String,
    default: null,
  },
  logFingerprint: {
    type: String,
    index: true,
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  timestamp: {
    type: Date,
    default: Date.now,
    expires: 604800, // 7-day TTL index
  },
});

logSchema.index({ machineId: 1, timestamp: -1 });
logSchema.index({ severity: 1, timestamp: -1 });

module.exports = mongoose.model('Log', logSchema);
