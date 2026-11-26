/**
 * logs.test.js — Tests for log bulk ingestion and deduplication.
 */

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-chars-long';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.AGENT_API_KEY = 'test-agent-key-12345678';
process.env.PORT = '5001';

// Mock Log model
let _logs = [];
const mockLog = {
  _reset: () => { _logs = []; },
  find: jest.fn(async (query) => {
    if (query && query.logFingerprint && query.logFingerprint.$in) {
      return _logs.filter((l) => query.logFingerprint.$in.includes(l.logFingerprint));
    }
    return _logs;
  }),
  insertMany: jest.fn(async (docs, opts) => {
    _logs.push(...docs);
    return { insertedCount: docs.length };
  }),
};
jest.mock('../models/Log', () => mockLog);
jest.mock('../config/database', () => ({ connect: jest.fn() }));

const logService = require('../services/log.service');

describe('Log Service — ingestLogsBatch', () => {
  beforeEach(() => {
    mockLog._reset();
    mockLog.find.mockClear();
    mockLog.insertMany.mockClear();
  });

  test('ingests a batch of new logs', async () => {
    const logs = [
      { machineId: 'm1', message: 'Test log A', severity: 'INFO', source: 'application', timestamp: new Date().toISOString(), logFingerprint: 'fp-A' },
      { machineId: 'm1', message: 'Test log B', severity: 'ERROR', source: 'application', timestamp: new Date().toISOString(), logFingerprint: 'fp-B' },
    ];

    // No existing fingerprints
    mockLog.find.mockResolvedValueOnce([]);

    const result = await logService.ingestLogsBatch(logs);
    expect(mockLog.insertMany).toHaveBeenCalledTimes(1);
    expect(result.inserted).toBe(2);
    expect(result.duplicates).toBe(0);
  });

  test('skips duplicate logs (same fingerprint already in DB)', async () => {
    const logs = [
      { machineId: 'm1', message: 'Already seen', severity: 'INFO', source: 'application', timestamp: new Date().toISOString(), logFingerprint: 'fp-DUP' },
      { machineId: 'm1', message: 'New log', severity: 'WARN', source: 'application', timestamp: new Date().toISOString(), logFingerprint: 'fp-NEW' },
    ];

    // Simulate fp-DUP already in DB
    mockLog.find.mockResolvedValueOnce([{ logFingerprint: 'fp-DUP' }]);

    const result = await logService.ingestLogsBatch(logs);
    // Only fp-NEW should be inserted
    const insertedDocs = mockLog.insertMany.mock.calls[0]?.[0] || [];
    expect(insertedDocs.every((d) => d.logFingerprint !== 'fp-DUP')).toBe(true);
    expect(result.duplicates).toBe(1);
    expect(result.inserted).toBe(1);
  });

  test('returns 0 inserted for empty batch', async () => {
    const result = await logService.ingestLogsBatch([]);
    expect(result.inserted).toBe(0);
    expect(mockLog.insertMany).not.toHaveBeenCalled();
  });

  test('logs without fingerprints bypass deduplication check', async () => {
    const logs = [
      { machineId: 'm1', message: 'No fingerprint', severity: 'DEBUG', source: 'application', timestamp: new Date().toISOString() },
    ];
    // No fingerprints → find not called with $in check for them
    mockLog.find.mockResolvedValueOnce([]);

    const result = await logService.ingestLogsBatch(logs);
    expect(result.inserted).toBe(1);
  });
});
