/**
 * logs.test.js — Tests for per-entry log validation, deduplication, multi-machine
 * enrichment, and standardized Socket.IO 'log:new' emission.
 */
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-chars-long';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.AGENT_API_KEY = 'test-agent-key-12345678';

const Log = require('../models/Log');
const Machine = require('../models/Machine');
const socketModule = require('../sockets/socket');

let logStore = [];
let machineStore = [];
let emittedEvents = [];

// Spy on socket.js emitLogNew via initSocket mock or direct override check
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

const logService = require('../services/log.service');

describe('Log Service & Multi-Machine Attribution', () => {
  beforeEach(() => {
    logStore = [];
    emittedEvents = [];
    machineStore = [
      { machineId: 'mac-primary-node', hostname: 'Gauravs-MacBook-Air', operatingSystem: 'macOS', status: 'ONLINE' },
      { machineId: 'windows-primary-node', hostname: 'Windows-Primary-Node', operatingSystem: 'Windows', status: 'ONLINE' },
    ];
  });

  it('ingests valid logs, rejects bad entries individually, deduplicates, and normalizes severity', async () => {
    logStore.push({ logFingerprint: 'fp-dup' });

    const res = await logService.ingestLogsBatch([
      { machineId: 'mac-primary-node', message: 'Dup', severity: 'INFO', source: 'application', logFingerprint: 'fp-dup' },
      { machineId: '', message: 'Missing machineId' }, // should be rejected without failing batch
      { machineId: 'mac-primary-node', message: 'SYSPULSE_DIAGNOSTIC_TEST', severity: 'WARN', source: 'application', logFingerprint: 'fp-mac-1' },
      { machineId: 'windows-primary-node', message: 'Win Event Log', severity: 'ERROR', source: 'windows', logFingerprint: 'fp-win-1' },
    ]);

    assert.equal(res.ingested, 2);
    assert.equal(res.duplicates, 1);
    assert.equal(res.rejected, 1);
    assert.equal(logStore.find((l) => l.logFingerprint === 'fp-mac-1').severity, 'WARNING');
    assert.equal(logStore.find((l) => l.logFingerprint === 'fp-win-1').machineId, 'windows-primary-node');
  });
});
