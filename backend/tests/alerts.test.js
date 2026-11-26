/**
 * alerts.test.js — Tests for alert threshold persistence and alert lifecycle.
 */

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-chars-long';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.AGENT_API_KEY = 'test-agent-key-12345678';
process.env.PORT = '5001';

// Mock Settings model
let _settings = null;
const mockSettings = {
  findOne: jest.fn(async () => _settings),
  findOneAndUpdate: jest.fn(async (filter, update, opts) => {
    _settings = { ..._settings, ...update.$set };
    return _settings;
  }),
  _reset: () => { _settings = null; },
};
jest.mock('../models/Settings', () => mockSettings);

// Mock Alert model
let _alerts = [];
const nextId = (() => { let i = 0; return () => `alert-${++i}`; })();
const mockAlertModel = function (data) {
  Object.assign(this, data);
  this._id = nextId();
  this.save = async () => { _alerts.push(this); return this; };
};
mockAlertModel.findOne = jest.fn(async (q) => {
  return _alerts.find((a) =>
    (!q.machineId || a.machineId === q.machineId) &&
    (!q.type || a.type === q.type) &&
    (!q.status || (Array.isArray(q.status.$in) ? q.status.$in.includes(a.status) : a.status === q.status))
  ) || null;
});
mockAlertModel.find = jest.fn(async (q) => {
  return _alerts.filter((a) =>
    (!q.machineId || a.machineId === q.machineId) &&
    (!q.status || a.status === q.status)
  );
});
mockAlertModel.findByIdAndUpdate = jest.fn(async (id, update) => {
  const a = _alerts.find((x) => x._id === id);
  if (a) Object.assign(a, update.$set);
  return a;
});
mockAlertModel._reset = () => { _alerts = []; };
jest.mock('../models/Alert', () => mockAlertModel);
jest.mock('../config/database', () => ({ connect: jest.fn() }));

const alertService = require('../services/alert.service');

describe('Alert Service — threshold management', () => {
  beforeEach(() => {
    mockSettings._reset();
    mockSettings.findOne.mockClear();
    mockSettings.findOneAndUpdate.mockClear();
  });

  test('loadThresholdsFromDB uses defaults when no settings in DB', async () => {
    await alertService.loadThresholdsFromDB();
    const t = alertService.getThresholds();
    expect(t.cpu.warning).toBe(75);
    expect(t.cpu.critical).toBe(90);
    expect(t.ram.warning).toBe(80);
    expect(t.disk.critical).toBe(95);
  });

  test('loadThresholdsFromDB merges DB values over defaults', async () => {
    _settings = {
      key: 'alertThresholds',
      value: { cpu: { warning: 60, critical: 85 }, ram: { warning: 70, critical: 88 }, disk: { warning: 80, critical: 92 } },
    };
    await alertService.loadThresholdsFromDB();
    const t = alertService.getThresholds();
    expect(t.cpu.warning).toBe(60);
    expect(t.cpu.critical).toBe(85);
    expect(t.ram.warning).toBe(70);
  });

  test('updateThresholds persists to DB and returns new thresholds', async () => {
    const updated = await alertService.updateThresholds(
      { cpu: { warning: 65, critical: 88 }, ram: { warning: 78, critical: 93 }, disk: { warning: 82, critical: 94 } },
      'admin-user'
    );
    expect(mockSettings.findOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(updated.cpu.warning).toBe(65);
  });

  test('updateThresholds rejects out-of-range values', async () => {
    await expect(
      alertService.updateThresholds({ cpu: { warning: 150, critical: 200 } }, 'admin')
    ).rejects.toThrow();
  });
});

describe('Alert Service — alert creation and deduplication', () => {
  beforeEach(() => {
    mockAlertModel._reset();
    mockAlertModel.findOne.mockClear();
    // Reset to known defaults
    _settings = null;
    alertService.loadThresholdsFromDB();
  });

  test('creates a WARNING alert when CPU exceeds warning threshold', async () => {
    const metric = { machineId: 'machine-1', cpuUsage: 80, ramUsage: 50, diskUsage: 50 };
    await alertService.evaluateMetric(metric);
    const created = _alerts.find((a) => a.type === 'CPU_USAGE' && a.severity === 'WARNING');
    expect(created).toBeDefined();
  });

  test('does not duplicate an active alert for same machine+type', async () => {
    // Pre-seed an active alert
    _alerts.push({ _id: 'existing-1', machineId: 'machine-2', type: 'CPU_USAGE', severity: 'WARNING', status: 'ACTIVE' });
    mockAlertModel.findOne.mockResolvedValueOnce(_alerts[0]);

    const metric = { machineId: 'machine-2', cpuUsage: 85, ramUsage: 50, diskUsage: 50 };
    await alertService.evaluateMetric(metric);

    // Should not create a new one
    const cpuAlerts = _alerts.filter((a) => a.machineId === 'machine-2' && a.type === 'CPU_USAGE');
    expect(cpuAlerts.length).toBe(1);
  });

  test('auto-resolves active alert when metric returns to safe level', async () => {
    // Pre-seed an active alert
    const existing = { _id: 'existing-2', machineId: 'machine-3', type: 'CPU_USAGE', severity: 'WARNING', status: 'ACTIVE' };
    _alerts.push(existing);
    mockAlertModel.findOne.mockResolvedValueOnce(null); // no active for below-threshold path
    mockAlertModel.find.mockResolvedValueOnce([existing]);

    const metric = { machineId: 'machine-3', cpuUsage: 30, ramUsage: 30, diskUsage: 30 };
    await alertService.evaluateMetric(metric);
    expect(mockAlertModel.findByIdAndUpdate).toHaveBeenCalled();
  });
});
