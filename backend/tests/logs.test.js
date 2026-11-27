/**
 * logs.test.js — Tests for log severity normalization, originalSeverity preservation,
 * separation from threshold alerts, per-entry validation, and multi-machine attribution.
 */
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-chars-long';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.AGENT_API_KEY = 'test-agent-key-12345678';

const Log = require('../models/Log');
const Machine = require('../models/Machine');
const Alert = require('../models/Alert');

let logStore = [];
let machineStore = [];
let alertStore = [];

Log.find = (q) => ({
  lean: async () => {
    if (q?.logFingerprint?.$in) {
      return logStore.filter((l) => q.logFingerprint.$in.includes(l.logFingerprint));
    }
    return logStore;
  },
});
Log.insertMany = async (docs) => {
  const saved = docs.map((d, idx) => ({ ...d, _id: `log-${logStore.length + idx + 1}` }));
  logStore.push(...saved);
  return saved;
};

Machine.find = (q) => ({
  lean: async () => {
    if (q?.machineId?.$in) {
      return machineStore.filter((m) => q.machineId.$in.includes(m.machineId));
    }
    return machineStore;
  },
});

Alert.findOne = async () => null;
Alert.findOneAndUpdate = async (filter, update, opts) => {
  if (opts?.upsert) {
    const a = { ...(update.$setOnInsert || {}), ...(update.$set || {}), _id: `alert-${alertStore.length + 1}` };
    alertStore.push(a);
    return a;
  }
  return null;
};

const logService = require('../services/log.service');

describe('Log Service, Severity & Multi-Machine Attribution', () => {
  beforeEach(() => {
    logStore = [];
    alertStore = [];
    machineStore = [
      { machineId: 'mac-primary-node', hostname: 'Gauravs-MacBook-Air', operatingSystem: 'macOS', status: 'ONLINE' },
      { machineId: 'windows-primary-node', hostname: 'Windows-Primary-Node', operatingSystem: 'Windows', status: 'ONLINE' },
    ];
  });

  it('normalizes severities without converting unknown or INFO/DEBUG to ERROR', () => {
    assert.equal(logService.normalizeSeverity('fault'), 'CRITICAL');
    assert.equal(logService.normalizeSeverity('error'), 'ERROR');
    assert.equal(logService.normalizeSeverity('WARN'), 'WARNING');
    assert.equal(logService.normalizeSeverity('default'), 'INFO');
    assert.equal(logService.normalizeSeverity('Information'), 'INFO');
    assert.equal(logService.normalizeSeverity('Verbose'), 'DEBUG');
    assert.equal(logService.normalizeSeverity('some_unknown_value'), 'INFO');
  });

  it('preserves originalSeverity, does not create alerts for ERROR logs, and keeps machine attribution', async () => {
    const res = await logService.ingestLogsBatch([
      { machineId: 'mac-primary-node', message: 'Normal info', severity: 'INFO', originalSeverity: 'default', source: 'macos', logFingerprint: 'fp-1' },
      { machineId: 'mac-primary-node', message: 'Debug trace', severity: 'DEBUG', originalSeverity: 'debug', source: 'macos', logFingerprint: 'fp-2' },
      { machineId: 'windows-primary-node', message: 'Disk read retry', severity: 'ERROR', originalSeverity: 'Error', source: 'windows', logFingerprint: 'fp-3' },
      { machineId: 'windows-primary-node', message: 'Kernel panic', severity: 'CRITICAL', originalSeverity: 'Critical', source: 'windows', logFingerprint: 'fp-4' },
    ]);

    assert.equal(res.ingested, 4);
    assert.equal(logStore.find((l) => l.logFingerprint === 'fp-1').originalSeverity, 'default');
    assert.equal(logStore.find((l) => l.logFingerprint === 'fp-2').severity, 'DEBUG');
    assert.equal(logStore.find((l) => l.logFingerprint === 'fp-3').severity, 'ERROR');
    // Only CRITICAL log triggers LOG_CRITICAL_EVENT, NOT ERROR log
    assert.equal(alertStore.length, 1);
    assert.equal(alertStore[0].machineId, 'windows-primary-node');
  });
});
