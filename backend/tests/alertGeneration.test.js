/**
 * alertGeneration.test.js — Comprehensive tests for CPU, RAM, multi-volume Disk alerts,
 * missing metrics, auto-resolution, duplicate prevention, concurrency, and immediate threshold reevaluation.
 */
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-chars-long';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.AGENT_API_KEY = 'test-agent-key-12345678';

const Alert = require('../models/Alert');
const Settings = require('../models/Settings');
const Machine = require('../models/Machine');
const Metric = require('../models/Metric');

let alertStore = [];
let settingsDoc = null;
let machineStore = [];
let metricStore = [];
let idSeq = 1;

// Helper to match simple Mongoose filter queries
const matchesAlert = (a, q) => {
  if (q.machineId && a.machineId !== q.machineId) return false;
  if (q.type && a.type !== q.type) return false;
  if ('mount' in q && (a.mount || null) !== (q.mount || null)) return false;
  if (q.status) {
    if (q.status.$in && !q.status.$in.includes(a.status)) return false;
    if (typeof q.status === 'string' && a.status !== q.status) return false;
  }
  return true;
};

Alert.findOne = async (q) => alertStore.find((a) => matchesAlert(a, q)) || null;
Alert.findOneAndUpdate = async (filter, update, opts = {}) => {
  let existing = alertStore.find((a) => matchesAlert(a, filter));
  if (existing) {
    Object.assign(existing, update.$set || {});
    return existing;
  }
  if (opts.upsert) {
    const doc = new Alert({
      ...(update.$setOnInsert || {}),
      ...(update.$set || {}),
    });
    doc._id = `alert-${idSeq++}`;
    doc.save = async function () { return this; };
    alertStore.push(doc);
    return doc;
  }
  return null;
};
Alert.prototype.save = async function () {
  return this;
};

Settings.findOne = async () => settingsDoc;
Settings.findOneAndUpdate = async (_f, update) => {
  settingsDoc = { key: 'alertThresholds', value: update.value };
  return settingsDoc;
};

Machine.find = (q = {}) => ({
  lean: async () => {
    if (q?.machineId?.$in) {
      return machineStore.filter((m) => q.machineId.$in.includes(m.machineId));
    }
    return machineStore;
  },
});
Machine.findOne = (q = {}) => ({
  lean: async () => machineStore.find((m) => m.machineId === q.machineId) || null,
});
Metric.findOne = (q) => ({
  sort: () => ({
    lean: async () => {
      const list = metricStore.filter((m) => m.machineId === q.machineId);
      return list[list.length - 1] || null;
    },
  }),
});

const alertService = require('../services/alert.service');

describe('Alert Generation & Multi-Volume Disk Evaluation', () => {
  beforeEach(async () => {
    alertStore = [];
    settingsDoc = null;
    machineStore = [];
    metricStore = [];
    alertService._resetCounters();
    await alertService.loadThresholdsFromDB();
  });

  it('generates CPU_WARNING when CPU >= warning and CPU_CRITICAL only after 3 consecutive readings', async () => {
    await alertService.evaluateMetricsAlerts({ machineId: 'm1', cpuUsage: 78 });
    assert.equal(alertStore.filter((a) => a.type === 'CPU_WARNING' && a.status === 'ACTIVE').length, 1);

    // 1st and 2nd critical readings should NOT trigger CPU_CRITICAL yet
    await alertService.evaluateMetricsAlerts({ machineId: 'm1', cpuUsage: 92 });
    await alertService.evaluateMetricsAlerts({ machineId: 'm1', cpuUsage: 94 });
    assert.equal(alertStore.filter((a) => a.type === 'CPU_CRITICAL' && a.status === 'ACTIVE').length, 0);

    // 3rd consecutive reading triggers CPU_CRITICAL and resolves CPU_WARNING
    await alertService.evaluateMetricsAlerts({ machineId: 'm1', cpuUsage: 95 });
    assert.equal(alertStore.filter((a) => a.type === 'CPU_CRITICAL' && a.status === 'ACTIVE').length, 1);
    assert.equal(alertStore.find((a) => a.type === 'CPU_WARNING').status, 'RESOLVED');
  });

  it('generates RAM_WARNING and RAM_CRITICAL alerts', async () => {
    await alertService.evaluateMetricsAlerts({ machineId: 'm1', ramUsage: 82 });
    assert.equal(alertStore.filter((a) => a.type === 'RAM_WARNING' && a.status === 'ACTIVE').length, 1);

    await alertService.evaluateMetricsAlerts({ machineId: 'm1', ramUsage: 93 });
    assert.equal(alertStore.filter((a) => a.type === 'RAM_CRITICAL' && a.status === 'ACTIVE').length, 1);
    assert.equal(alertStore.find((a) => a.type === 'RAM_WARNING').status, 'RESOLVED');
  });

  it('generates ACTIVE DISK_WARNING for mac-primary-node /System/Volumes/Data at 87.3% (warning 85%, critical 95%)', async () => {
    await alertService.evaluateMetricsAlerts({
      machineId: 'mac-primary-node',
      cpuUsage: 22.0,
      ramUsage: 60.0,
      diskUsage: 87.3,
      diskDrives: [
        { fs: '/dev/disk3s1s1', mount: '/', role: 'system', usePercent: 33.3 },
        { fs: '/dev/disk3s5', mount: '/System/Volumes/Data', role: 'data', usePercent: 87.3 },
      ],
    });

    const active = alertStore.filter((a) => a.status === 'ACTIVE');
    assert.equal(active.length, 1);
    assert.equal(active[0].type, 'DISK_WARNING');
    assert.equal(active[0].severity, 'WARNING');
    assert.equal(active[0].machineId, 'mac-primary-node');
    assert.equal(active[0].mount, '/System/Volumes/Data');
    assert.equal(active[0].metadata.mount, '/System/Volumes/Data');
    assert.equal(active[0].metadata.diskUsage, 87.3);
    assert.equal(active[0].metadata.warningThreshold, 85);
  });

  it('evaluates multiple disk volumes independently with distinct incident identities', async () => {
    await alertService.evaluateMetricsAlerts({
      machineId: 'mac-primary-node',
      diskDrives: [
        { mount: '/', role: 'system', usePercent: 33.3 },
        { mount: '/System/Volumes/Data', role: 'data', usePercent: 87.3 },
        { mount: '/Volumes/Backup', role: 'external', usePercent: 96.4 },
      ],
    });

    const active = alertStore.filter((a) => a.status === 'ACTIVE');
    assert.equal(active.length, 2);
    const dataAlert = active.find((a) => a.mount === '/System/Volumes/Data');
    const extAlert = active.find((a) => a.mount === '/Volumes/Backup');
    assert.equal(dataAlert.type, 'DISK_WARNING');
    assert.equal(extAlert.type, 'DISK_CRITICAL');
  });

  it('evaluates available metrics independently when individual metrics are null/missing', async () => {
    // Missing CPU must not block RAM or Disk
    await alertService.evaluateMetricsAlerts({
      machineId: 'm-partial-1',
      cpuUsage: null,
      ramUsage: 85,
      diskDrives: [{ mount: '/System/Volumes/Data', usePercent: 88 }],
    });
    assert.equal(alertStore.filter((a) => a.machineId === 'm-partial-1' && a.status === 'ACTIVE').length, 2);

    // Missing RAM & Disk must not block CPU
    await alertService.evaluateMetricsAlerts({
      machineId: 'm-partial-2',
      cpuUsage: 80,
      ramUsage: null,
      diskUsage: null,
    });
    assert.equal(alertStore.filter((a) => a.machineId === 'm-partial-2' && a.type === 'CPU_WARNING').length, 1);
  });

  it('auto-resolves alerts when metrics return to safe levels and preserves acknowledged history', async () => {
    await alertService.evaluateMetricsAlerts({
      machineId: 'mac-primary-node',
      diskDrives: [{ mount: '/System/Volumes/Data', usePercent: 87.3 }],
    });

    // Simulate admin acknowledging
    alertStore[0].status = 'ACKNOWLEDGED';
    alertStore[0].acknowledgedBy = 'admin';
    alertStore[0].acknowledgedAt = new Date();

    // Disk drops to safe level
    await alertService.evaluateMetricsAlerts({
      machineId: 'mac-primary-node',
      diskDrives: [{ mount: '/System/Volumes/Data', usePercent: 72.0 }],
    });

    assert.equal(alertStore[0].status, 'RESOLVED');
    assert.equal(alertStore[0].acknowledgedBy, 'admin');
    assert.equal(alertStore[0].resolvedBy, 'system-auto-resolve');
  });

  it('prevents duplicate active alerts across repeated breaches and concurrent E11000 races', async () => {
    await alertService.evaluateMetricsAlerts({
      machineId: 'mac-primary-node',
      diskDrives: [{ mount: '/System/Volumes/Data', usePercent: 87.3 }],
    });
    await alertService.evaluateMetricsAlerts({
      machineId: 'mac-primary-node',
      diskDrives: [{ mount: '/System/Volumes/Data', usePercent: 89.1 }],
    });

    const active = alertStore.filter((a) => a.type === 'DISK_WARNING' && a.status === 'ACTIVE');
    assert.equal(active.length, 1);
    assert.equal(active[0].metadata.diskUsage, 89.1);

    // Simulate E11000 duplicate key race in createAlert
    const origFindOne = Alert.findOne;
    const origFindOneAndUpdate = Alert.findOneAndUpdate;
    Alert.findOne = async () => null; // simulate two concurrent requests both missing findOne
    let callCount = 0;
    Alert.findOneAndUpdate = async (filter, update) => {
      callCount++;
      if (callCount === 1) {
        const err = new Error('E11000 duplicate key');
        err.code = 11000;
        throw err;
      }
      return origFindOneAndUpdate(filter, update, { upsert: false });
    };

    const recovered = await alertService.createAlert({
      machineId: 'mac-primary-node',
      type: 'DISK_WARNING',
      mount: '/System/Volumes/Data',
      severity: 'WARNING',
      message: 'Concurrent update',
      metadata: { diskUsage: 90.0 },
    });
    assert.ok(recovered);
    assert.equal(alertStore.filter((a) => a.type === 'DISK_WARNING' && a.status === 'ACTIVE').length, 1);

    Alert.findOne = origFindOne;
    Alert.findOneAndUpdate = origFindOneAndUpdate;
  });

  it('immediately reevaluates latest metrics for all registered machines when thresholds are saved', async () => {
    machineStore.push({ machineId: 'mac-primary-node', hostname: 'MacBook-Pro', operatingSystem: 'macOS' });
    metricStore.push({
      machineId: 'mac-primary-node',
      cpuUsage: 15,
      ramUsage: 60,
      diskUsage: 82.0,
      diskDrives: [{ mount: '/System/Volumes/Data', role: 'data', usePercent: 82.0 }],
    });

    // At default 85%, no alert exists yet
    await alertService.evaluateMetricsAlerts(metricStore[0]);
    assert.equal(alertStore.length, 0);

    // Admin lowers disk warning threshold to 80% -> should immediately generate DISK_WARNING
    const { reevaluation } = await alertService.updateThresholds(
      { disk: { warning: 80, critical: 95 } },
      'admin'
    );

    assert.deepEqual(reevaluation.evaluatedMachines, ['mac-primary-node']);
    assert.equal(reevaluation.errors.length, 0);
    const active = alertStore.filter((a) => a.status === 'ACTIVE');
    assert.equal(active.length, 1);
    assert.equal(active[0].type, 'DISK_WARNING');
    assert.equal(active[0].mount, '/System/Volumes/Data');
    assert.equal(active[0].metadata.warningThreshold, 80);
  });
});
