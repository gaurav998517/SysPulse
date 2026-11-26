/**
 * commands.test.js — Tests for command allowlisting and lifecycle.
 */
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-chars-long';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.AGENT_API_KEY = 'test-agent-key-12345678';

const Command = require('../models/Command');
let cmdStore = [];

Command.findOne = async (q) => cmdStore.find((c) => {
  if (q.machineId && c.machineId !== q.machineId) return false;
  if (q.commandType && c.commandType !== q.commandType) return false;
  if (q.status?.$in && !q.status.$in.includes(c.status)) return false;
  return true;
}) || null;
Command.find = (q) => ({
  sort: () => cmdStore.filter((c) => c.machineId === q.machineId && c.status === q.status),
});
Command.updateMany = async () => ({ modifiedCount: 0 });
Command.findById = async (id) => cmdStore.find((c) => c._id === id) || null;
Command.prototype.save = async function () {
  if (!this._id) this._id = `cmd-${cmdStore.length + 1}`;
  if (!cmdStore.includes(this)) cmdStore.push(this);
  return this;
};

const commandService = require('../services/command.service');

describe('Command Service', () => {
  beforeEach(() => { cmdStore = []; });

  it('rejects non-allowlisted commands', async () => {
    await assert.rejects(
      () => commandService.createCommand({ machineId: 'm1', commandType: 'EXEC_SHELL', requestedBy: 'admin' }),
      /not allowlisted/i
    );
  });

  it('creates allowlisted command and prevents concurrent CPU_TEST_START', async () => {
    const cmd = await commandService.createCommand({
      machineId: 'm1',
      commandType: 'CPU_TEST_START',
      requestedBy: 'admin',
      params: { duration: 15 },
    });
    assert.equal(cmd.status, 'PENDING');

    await assert.rejects(
      () => commandService.createCommand({ machineId: 'm1', commandType: 'CPU_TEST_START', requestedBy: 'admin' }),
      /already pending/i
    );
  });

  it('transitions command status to RUNNING then COMPLETED', async () => {
    const cmd = await commandService.createCommand({
      machineId: 'm1',
      commandType: 'HEALTH_REPORT',
      requestedBy: 'admin',
    });
    await commandService.updateCommandResult(cmd._id, { status: 'RUNNING' });
    assert.equal(cmd.status, 'RUNNING');

    await commandService.updateCommandResult(cmd._id, { status: 'COMPLETED', result: { ok: true } });
    assert.equal(cmd.status, 'COMPLETED');
    assert.ok(cmd.completedAt);
  });
});
