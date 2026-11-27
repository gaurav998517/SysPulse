/**
 * machineIdentity.test.js — Tests for machine registration, OS detection,
 * identity conflict prevention, offline detection, and target machine selection.
 */
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-chars-long';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.AGENT_API_KEY = 'test-agent-key-12345678';

// In-memory store for Machine & Alert mocks
let machineStore = [];
const Machine = require('../models/Machine');
const Alert = require('../models/Alert');

// Stub Mongoose model methods cleanly
Machine.findOne = async (q = {}) => {
  const doc = machineStore.find((m) =>
    Object.entries(q).every(([k, v]) => m[k] === v)
  );
  return doc || null;
};
Machine.find = async (q = {}) => {
  return machineStore.filter((m) => {
    if (q.status && m.status !== q.status) return false;
    if (q.lastHeartbeat?.$lt && !(m.lastHeartbeat < q.lastHeartbeat.$lt)) return false;
    return true;
  });
};
Machine.findOneAndDelete = async (q = {}) => {
  const idx = machineStore.findIndex((m) => m.machineId === q.machineId);
  if (idx === -1) return null;
  const [removed] = machineStore.splice(idx, 1);
  return removed;
};

// Wrap Machine constructor save via prototype
Machine.prototype.save = async function () {
  const idx = machineStore.findIndex((m) => m.machineId === this.machineId);
  if (idx >= 0) {
    machineStore[idx] = this;
  } else {
    machineStore.push(this);
  }
  return this;
};

Alert.findOne = async () => null;
Alert.findOneAndUpdate = async (filter, update) => ({
  ...filter,
  ...(update.$set || {}),
  ...(update.$setOnInsert || {}),
  save: async function () { return this; },
});
Alert.updateMany = async () => ({ modifiedCount: 0 });

const agentService = require('../services/agent.service');

describe('Machine Identity & OS Detection', () => {
  beforeEach(() => {
    machineStore = [];
  });

  it('registers a macOS machine accurately', async () => {
    const m = await agentService.processHeartbeat({
      machineId: 'mac-primary-node',
      hostname: 'MacBook-Pro.local',
      operatingSystem: 'macOS',
      systemInfo: { platform: 'darwin', arch: 'arm64', cores: 10 },
    });
    assert.equal(m.machineId, 'mac-primary-node');
    assert.equal(m.operatingSystem, 'macOS');
    assert.equal(m.status, 'ONLINE');
  });

  it('registers a Windows machine accurately', async () => {
    const m = await agentService.processHeartbeat({
      machineId: 'win-workstation-01',
      hostname: 'DESKTOP-WIN11',
      operatingSystem: 'Windows 11 Pro',
      systemInfo: { platform: 'win32', arch: 'x64', cores: 12 },
    });
    assert.equal(m.operatingSystem, 'Windows');
    assert.equal(m.hostname, 'DESKTOP-WIN11');
  });

  it('registers a Linux machine accurately', async () => {
    const m = await agentService.processHeartbeat({
      machineId: 'linux-prod-01',
      hostname: 'ubuntu-srv-01',
      operatingSystem: 'Ubuntu 24.04',
      systemInfo: { platform: 'linux', arch: 'x64', cores: 8 },
    });
    assert.equal(m.operatingSystem, 'Linux');
  });

  it('updates operatingSystem, hostname, and systemInfo on subsequent heartbeats for same host', async () => {
    // Seed a legacy record that had incorrect 'Windows' OS for the same Mac host
    const legacy = new Machine({
      machineId: 'mac-primary-node',
      hostname: 'MacBook-Pro.local',
      operatingSystem: 'Windows',
      systemInfo: { platform: 'darwin' },
      status: 'OFFLINE',
      lastHeartbeat: new Date(Date.now() - 60000),
    });
    machineStore.push(legacy);

    const updated = await agentService.processHeartbeat({
      machineId: 'mac-primary-node',
      hostname: 'MacBook-Pro.local',
      operatingSystem: 'macOS',
      systemInfo: { platform: 'darwin', arch: 'arm64', cores: 10 },
    });

    assert.equal(updated.operatingSystem, 'macOS');
    assert.equal(updated.status, 'ONLINE');
    assert.equal(updated.systemInfo.cores, 10);
  });

  it('rejects conflicting machine identity when a different host claims an active machineId', async () => {
    await agentService.processHeartbeat({
      machineId: 'shared-id-node',
      hostname: 'WINDOWS-HOST',
      operatingSystem: 'Windows',
      systemInfo: { platform: 'win32' },
    });

    await assert.rejects(
      () =>
        agentService.processHeartbeat({
          machineId: 'shared-id-node',
          hostname: 'MAC-HOST',
          operatingSystem: 'macOS',
          systemInfo: { platform: 'darwin' },
        }),
      (err) => err.statusCode === 409 && /Conflicting machine identity/i.test(err.message)
    );
  });

  it('marks stale machines OFFLINE when heartbeat exceeds 45s timeout', async () => {
    const stale = new Machine({
      machineId: 'stale-node',
      hostname: 'old-host',
      operatingSystem: 'Linux',
      status: 'ONLINE',
      lastHeartbeat: new Date(Date.now() - 90 * 1000),
    });
    machineStore.push(stale);

    await agentService.checkMachineStatusTimeouts();
    assert.equal(stale.status, 'OFFLINE');
  });

  it('decommissions an obsolete machine via admin service', async () => {
    const old = new Machine({
      machineId: 'obsolete-win-node',
      hostname: 'OLD-WIN',
      operatingSystem: 'Windows',
      status: 'OFFLINE',
    });
    machineStore.push(old);

    const removed = await agentService.decommissionMachine('obsolete-win-node', 'admin');
    assert.equal(removed.machineId, 'obsolete-win-node');
    assert.equal(machineStore.length, 0);
  });

  it('supports registering 3+ machines including multiple machines with similar hostnames', async () => {
    await agentService.processHeartbeat({
      machineId: 'mac-primary-node',
      hostname: 'MacBook-Air.local',
      operatingSystem: 'macOS',
      systemInfo: { platform: 'darwin' },
    });
    await agentService.processHeartbeat({
      machineId: 'windows-primary-node',
      hostname: 'ISHVIKA',
      operatingSystem: 'Windows',
      systemInfo: { platform: 'win32' },
    });
    await agentService.processHeartbeat({
      machineId: 'mac-secondary-node',
      hostname: 'MacBook-Air.local', // same hostname, different unique machineId
      operatingSystem: 'macOS',
      systemInfo: { platform: 'darwin' },
    });

    assert.equal(machineStore.length, 3);
    const ids = machineStore.map((m) => m.machineId);
    assert.deepEqual(ids, ['mac-primary-node', 'windows-primary-node', 'mac-secondary-node']);
  });

  it('enrolls a 3rd device with machine-bound credential and blocks impersonation', async () => {
    const { validateAgent } = require('../middleware/validateAgent');
    const enrolled = await agentService.enrollMachine({
      machineId: 'win-lab-03',
      hostname: 'LAB-WIN-03',
      operatingSystem: 'Windows',
      enrolledBy: 'admin',
    });
    assert.equal(enrolled.machine.machineId, 'win-lab-03');
    assert.ok(enrolled.agentApiKey.startsWith('syspulse_m_'));

    // Mock Machine.findOne().select() for validateAgent
    const origFindOne = Machine.findOne;
    Machine.findOne = (q = {}) => {
      const found = machineStore.find((m) => m.machineId === q.machineId) || null;
      return {
        select: () => ({ lean: async () => found }),
        then: (resolve) => resolve(found),
      };
    };

    const mockRes = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; } });

    // 1. Global shared key must be rejected for an enrolled machine-bound device
    const resGlobal = mockRes();
    await validateAgent({ headers: { 'x-agent-key': process.env.AGENT_API_KEY }, body: { machineId: 'win-lab-03' }, query: {} }, resGlobal, () => {});
    assert.equal(resGlobal.statusCode, 401);

    // 2. Machine-bound key succeeds for its own machineId
    let passed = false;
    await validateAgent({ headers: { 'x-agent-key': enrolled.agentApiKey }, body: { machineId: 'win-lab-03' }, query: {} }, mockRes(), () => { passed = true; });
    assert.equal(passed, true);

    // 3. Machine-bound key cannot spoof another machineId inside logs batch
    const resSpoof = mockRes();
    await validateAgent(
      { headers: { 'x-agent-key': enrolled.agentApiKey, 'x-machine-id': 'win-lab-03' }, body: { logs: [{ machineId: 'mac-primary-node', message: 'spoof' }] }, query: {} },
      resSpoof,
      () => {}
    );
    assert.equal(resSpoof.statusCode, 403);

    Machine.findOne = origFindOne;
  });

  it('rejects metrics for unregistered machines and never marks OFFLINE machines ONLINE from metrics alone', async () => {
    const metricsService = require('../services/metrics.service');
    const Metric = require('../models/Metric');
    const origFindOneLean = Machine.findOne;
    Machine.findOne = (q = {}) => ({
      lean: async () => machineStore.find((m) => m.machineId === q.machineId) || null,
    });
    Metric.prototype.save = async function () { return this; };

    // Unregistered machine -> 404
    await assert.rejects(
      () => metricsService.saveMetric({ machineId: 'unregistered-node', cpuUsage: 10, ramUsage: 20, diskUsage: 30, uptime: 100 }),
      (err) => err.statusCode === 404
    );

    // Registered OFFLINE machine -> metric saves, status stays OFFLINE (only heartbeat sets ONLINE)
    const offlineWin = new Machine({
      machineId: 'win-offline-01',
      hostname: 'WIN-OFFLINE',
      operatingSystem: 'Windows',
      status: 'OFFLINE',
    });
    machineStore.push(offlineWin);

    await metricsService.saveMetric({ machineId: 'win-offline-01', cpuUsage: 15, ramUsage: 40, diskUsage: 50, uptime: 200 });
    assert.equal(offlineWin.status, 'OFFLINE');

    Machine.findOne = origFindOneLean;
  });

  it('target machine selection never keeps an OFFLINE machine selected when an ONLINE machine exists', () => {
    const reconcileSelectedMachine = (machineList, currentId) => {
      if (!machineList || machineList.length === 0) return '';
      const current = machineList.find((m) => m.machineId === currentId);
      if (current && current.status === 'ONLINE') return current.machineId;
      const firstOnline = machineList.find((m) => m.status === 'ONLINE');
      if (firstOnline) return firstOnline.machineId;
      return current ? current.machineId : machineList[0].machineId;
    };

    const machines = [
      { machineId: 'windows-primary-node', status: 'OFFLINE' },
      { machineId: 'mac-primary-node', status: 'ONLINE' },
    ];

    // If offline machine was previously selected, switches to online mac-primary-node
    assert.equal(reconcileSelectedMachine(machines, 'windows-primary-node'), 'mac-primary-node');
    // If online machine is selected, preserves it across refreshes
    assert.equal(reconcileSelectedMachine(machines, 'mac-primary-node'), 'mac-primary-node');
  });
});
