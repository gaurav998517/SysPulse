const mongoose = require('mongoose');

const alertSchema = new mongoose.Schema({
  machineId: {
    type: String,
    required: true,
    index: true,
  },
  type: {
    type: String,
    required: true, // e.g. 'CPU_CRITICAL', 'RAM_WARNING', 'DISK_CRITICAL', 'OFFLINE'
  },
  severity: {
    type: String,
    enum: ['INFO', 'WARNING', 'ERROR', 'CRITICAL'],
    required: true,
  },
  message: {
    type: String,
    required: true,
  },
  status: {
    type: String,
    enum: ['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'],
    default: 'ACTIVE',
    index: true,
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  acknowledgedAt: {
    type: Date,
    default: null,
  },
  acknowledgedBy: {
    type: String,
    default: null,
  },
  resolvedAt: {
    type: Date,
    default: null,
  },
  lastObservedAt: {
    type: Date,
    default: Date.now,
  },
});

alertSchema.index({ machineId: 1, status: 1 });

module.exports = mongoose.model('Alert', alertSchema);
