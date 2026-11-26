const mongoose = require('mongoose');

const commandSchema = new mongoose.Schema({
  machineId: {
    type: String,
    required: true,
    index: true,
  },
  commandType: {
    type: String,
    enum: [
      'HEALTH_REPORT',
      'AGENT_STATUS',
      'CPU_TEST_START',
      'CPU_TEST_STOP',
      'LOG_DIAGNOSTICS',
    ],
    required: true,
  },
  requestedBy: {
    type: String,
    required: true,
  },
  status: {
    type: String,
    enum: ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'EXPIRED'],
    default: 'PENDING',
    index: true,
  },
  params: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  result: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 5 * 60 * 1000), // 5 minutes
  },
  startedAt: {
    type: Date,
    default: null,
  },
  completedAt: {
    type: Date,
    default: null,
  },
});

// Compound indexes for agent polling and deduplication queries
commandSchema.index({ machineId: 1, status: 1 });
commandSchema.index({ machineId: 1, commandType: 1, status: 1 });
commandSchema.index({ machineId: 1, createdAt: -1 });

module.exports = mongoose.model('Command', commandSchema);
