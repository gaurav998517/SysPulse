const mongoose = require('mongoose');

const alertSchema = new mongoose.Schema({
  machineId: {
    type: String,
    required: true,
    index: true,
  },
  hostname: {
    type: String,
    default: 'Unknown Machine',
  },
  operatingSystem: {
    type: String,
    default: 'Unknown',
  },
  type: {
    type: String,
    required: true,
    // e.g. CPU_CRITICAL, CPU_WARNING, RAM_CRITICAL, RAM_WARNING,
    // DISK_CRITICAL, DISK_WARNING, AGENT_OFFLINE, LOG_CRITICAL_EVENT
  },
  // Distinct mount point for disk alerts (null for non-disk alerts)
  mount: {
    type: String,
    default: null,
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
  resolvedBy: {
    type: String,
    default: null,
  },
  lastObservedAt: {
    type: Date,
    default: Date.now,
  },
});

// Compound indexes for the most common query patterns
alertSchema.index({ machineId: 1, status: 1 });
alertSchema.index({ machineId: 1, type: 1, mount: 1, status: 1 });
alertSchema.index({ status: 1, createdAt: -1 });

// Partial unique index: guarantees at most ONE active/acknowledged alert per (machineId, type, mount)
// even under concurrent metric ingestion.
alertSchema.index(
  { machineId: 1, type: 1, mount: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] } },
  }
);

module.exports = mongoose.model('Alert', alertSchema);
