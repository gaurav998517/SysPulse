const mongoose = require('mongoose');

const logSchema = new mongoose.Schema({
  machineId: {
    type: String,
    required: true,
    index: true,
  },
  source: {
    type: String,
    // 'application' = app log file watcher
    // 'windows'     = Windows Event Log via PowerShell
    // 'macos'       = macOS unified logging (log show / log stream)
    // 'system'      = generic OS system log
    enum: ['application', 'windows', 'macos', 'system'],
    required: true,
    index: true,
  },
  severity: {
    type: String,
    enum: ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'],
    required: true,
    index: true,
  },
  originalSeverity: {
    type: String,
    default: null,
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
    unique: true, // Enforced at DB level to prevent duplicate logs under concurrency
    sparse: true, // Allow null/undefined for entries without a fingerprint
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
logSchema.index({ machineId: 1, source: 1, timestamp: -1 });

module.exports = mongoose.model('Log', logSchema);
