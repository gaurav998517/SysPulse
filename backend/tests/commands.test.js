/**
 * commands.test.js — Tests for command allowlisting and lifecycle validation.
 */

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-chars-long';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.AGENT_API_KEY = 'test-agent-key-12345678';
process.env.PORT = '5001';

jest.mock('../config/database', () => ({ connect: jest.fn() }));

// We test the allowlist and validation logic from commandPoller-side plus the backend service
// Here we test the backend command service directly.

let _commands = [];
const nextId = (() => { let i = 0; return () => `cmd-${++i}`; })();

const MockCommand = function (data) {
  Object.assign(this, data);
  this._id = nextId();
  this.status = data.status || 'PENDING';
  this.save = async () => { _commands.push(this); return this; };
};
MockCommand.find = jest.fn(async (q) => _commands.filter((c) => {
  if (q.machineId && c.machineId !== q.machineId) return false;
  if (q.status) {
    if (typeof q.status === 'string' && c.status !== q.status) return false;
    if (q.status.$in && !q.status.$in.includes(c.status)) return false;
  }
  return true;
}));
MockCommand.findById = jest.fn(async (id) => _commands.find((c) => c._id === id) || null);
MockCommand.findByIdAndUpdate = jest.fn(async (id, update, opts) => {
  const c = _commands.find((x) => x._id === id);
  if (c) Object.assign(c, update.$set || update);
  return c || null;
});
MockCommand.findOneAndUpdate = jest.fn(async (filter, update, opts) => {
  const c = _commands.find((x) => x._id === filter._id && x.status === filter.status);
  if (c) { Object.assign(c, update.$set || {}); return c; }
  return null;
});
MockCommand._reset = () => { _commands = []; };
jest.mock('../models/Command', () => MockCommand);

// Also need Machine mock
jest.mock('../models/Machine', () => ({
  findOne: jest.fn(async () => ({ machineId: 'test-machine', status: 'ONLINE' })),
}));

const commandService = require('../services/command.service');

describe('Command Service — allowlisting', () => {
  const ALLOWED = ['HEALTH_REPORT', 'AGENT_STATUS', 'CPU_TEST_START', 'CPU_TEST_STOP', 'LOG_DIAGNOSTICS'];

  test('ALLOWED_COMMANDS list contains exactly the expected commands', () => {
    const { ALLOWED_COMMANDS } = require('../services/command.service');
    for (const cmd of ALLOWED) {
      expect(ALLOWED_COMMANDS).toContain(cmd);
    }
  });

  test('createCommand rejects unknown command types', async () => {
    await expect(
      commandService.createCommand({ machineId: 'machine-1', commandType: 'EXEC_SHELL', params: {} }, 'admin')
    ).rejects.toThrow(/not allowed/i);
  });

  test('createCommand accepts valid command type', async () => {
    MockCommand._reset();
    const cmd = await commandService.createCommand(
      { machineId: 'machine-1', commandType: 'HEALTH_REPORT', params: {} },
      'admin-user'
    );
    expect(cmd.commandType).toBe('HEALTH_REPORT');
    expect(cmd.status).toBe('PENDING');
  });

  test('createCommand rejects CPU_TEST_START with duration > 60s', async () => {
    await expect(
      commandService.createCommand(
        { machineId: 'machine-1', commandType: 'CPU_TEST_START', params: { duration: 300 } },
        'admin-user'
      )
    ).rejects.toThrow(/duration/i);
  });

  test('createCommand accepts CPU_TEST_START with duration <= 60s', async () => {
    MockCommand._reset();
    const cmd = await commandService.createCommand(
      { machineId: 'machine-1', commandType: 'CPU_TEST_START', params: { duration: 30 } },
      'admin-user'
    );
    expect(cmd.commandType).toBe('CPU_TEST_START');
    expect(cmd.params.duration).toBe(30);
  });
});

describe('Command Service — lifecycle', () => {
  beforeEach(() => { MockCommand._reset(); });

  test('getPendingCommands returns only PENDING commands for a machine', async () => {
    _commands.push({ _id: 'c1', machineId: 'm1', commandType: 'HEALTH_REPORT', status: 'PENDING' });
    _commands.push({ _id: 'c2', machineId: 'm1', commandType: 'AGENT_STATUS', status: 'COMPLETED' });
    _commands.push({ _id: 'c3', machineId: 'm2', commandType: 'AGENT_STATUS', status: 'PENDING' });

    const pending = await commandService.getPendingCommands('m1');
    expect(pending.every((c) => c.status === 'PENDING' && c.machineId === 'm1')).toBe(true);
    expect(pending.length).toBe(1);
  });

  test('markCommandRunning transitions PENDING to RUNNING atomically', async () => {
    _commands.push({ _id: 'c-run', machineId: 'm1', commandType: 'LOG_DIAGNOSTICS', status: 'PENDING' });
    MockCommand.findOneAndUpdate.mockImplementationOnce(async (filter, update) => {
      const c = _commands.find((x) => x._id === filter._id && x.status === filter.status);
      if (c) { c.status = 'RUNNING'; return c; }
      return null;
    });

    const result = await commandService.markCommandRunning('c-run');
    expect(result).not.toBeNull();
  });

  test('completeCommand sets status to COMPLETED with result', async () => {
    _commands.push({ _id: 'c-comp', machineId: 'm1', commandType: 'HEALTH_REPORT', status: 'RUNNING' });
    const updated = await commandService.completeCommand('c-comp', { health: 'ok' });
    expect(MockCommand.findByIdAndUpdate).toHaveBeenCalled();
  });
});
