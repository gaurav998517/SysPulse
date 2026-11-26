/**
 * agent.test.js — Tests for agent heartbeat and machine registration logic.
 */

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-chars-long';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.AGENT_API_KEY = 'test-agent-key-12345678';
process.env.PORT = '5001';

jest.mock('../config/database', () => ({ connect: jest.fn() }));

let _machines = [];
const MockMachine = function (data) {
  Object.assign(this, data);
  this._id = 'machine-id-' + Math.random().toString(36).slice(2);
  this.save = async () => { _machines.push(this); return this; };
};
MockMachine.findOne = jest.fn(async (q) => _machines.find((m) => m.machineId === q.machineId) || null);
MockMachine.findOneAndUpdate = jest.fn(async (filter, update, opts) => {
  let m = _machines.find((x) => x.machineId === filter.machineId);
  if (m) {
    Object.assign(m, update.$set || {});
    return m;
  }
  if (opts?.upsert) {
    const newM = { ...filter, ...(update.$set || {}), ...(update.$setOnInsert || {}) };
    _machines.push(newM);
    return newM;
  }
  return null;
});
MockMachine._reset = () => { _machines = []; };
jest.mock('../models/Machine', () => MockMachine);

const machineService = require('../services/machine.service');

describe('Machine Service — heartbeat handling', () => {
  beforeEach(() => {
    MockMachine._reset();
    MockMachine.findOneAndUpdate.mockClear();
    MockMachine.findOne.mockClear();
  });

  test('registers a new machine on first heartbeat', async () => {
    const payload = {
      machineId: 'new-machine-1',
      hostname: 'test-host',
      ipAddress: '192.168.1.1',
      operatingSystem: 'macOS',
      agentVersion: '1.0.0',
    };

    await machineService.updateHeartbeat(payload);
    expect(MockMachine.findOneAndUpdate).toHaveBeenCalledWith(
      { machineId: 'new-machine-1' },
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'ONLINE', hostname: 'test-host' }),
      }),
      expect.objectContaining({ upsert: true })
    );
  });

  test('updates lastHeartbeat and status to ONLINE on subsequent heartbeats', async () => {
    _machines.push({
      machineId: 'existing-machine',
      hostname: 'my-host',
      status: 'OFFLINE',
      lastHeartbeat: new Date(Date.now() - 120000),
    });

    await machineService.updateHeartbeat({
      machineId: 'existing-machine',
      hostname: 'my-host',
      ipAddress: '10.0.0.1',
      operatingSystem: 'Windows 11',
      agentVersion: '1.0.0',
    });

    // The upsert update should set status to ONLINE
    const updateCall = MockMachine.findOneAndUpdate.mock.calls[0];
    expect(updateCall[1].$set.status).toBe('ONLINE');
  });

  test('getMachines returns list of machines', async () => {
    _machines.push({ machineId: 'm1', hostname: 'host1', status: 'ONLINE' });
    _machines.push({ machineId: 'm2', hostname: 'host2', status: 'OFFLINE' });

    // Mock find
    MockMachine.find = jest.fn(async () => _machines);
    const machines = await machineService.getMachines();
    expect(machines.length).toBe(2);
  });
});
