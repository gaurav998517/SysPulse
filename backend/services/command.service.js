const Command = require('../models/Command');
const { broadcastEvent } = require('../sockets/socket');

const ALLOWLISTED_COMMANDS = [
  'HEALTH_REPORT',
  'AGENT_STATUS',
  'CPU_TEST_START',
  'CPU_TEST_STOP',
  'LOG_DIAGNOSTICS',
];

const createCommand = async ({ machineId, commandType, requestedBy, params = {} }) => {
  if (!ALLOWLISTED_COMMANDS.includes(commandType)) {
    throw new Error(`Command '${commandType}' is not allowlisted.`);
  }

  // Prevent multiple CPU_TEST_START commands pending or running at once
  if (commandType === 'CPU_TEST_START') {
    const existing = await Command.findOne({
      machineId,
      commandType: 'CPU_TEST_START',
      status: { $in: ['PENDING', 'RUNNING'] },
    });
    if (existing) {
      throw new Error('A CPU test is already pending or actively executing.');
    }
  }

  const command = new Command({
    machineId,
    commandType,
    requestedBy,
    params,
    status: 'PENDING',
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 5 * 60 * 1000), // 5 min expiry
  });

  await command.save();

  broadcastEvent('command-updated', command);
  return command;
};

const getPendingCommandsForAgent = async (machineId) => {
  const now = new Date();
  // Expire overdue commands
  await Command.updateMany(
    {
      machineId,
      status: 'PENDING',
      expiresAt: { $lt: now },
    },
    {
      status: 'EXPIRED',
      completedAt: now,
    }
  );

  return Command.find({
    machineId,
    status: 'PENDING',
    expiresAt: { $gte: now },
  }).sort({ createdAt: 1 });
};

const updateCommandResult = async (commandId, { status, result }) => {
  const command = await Command.findById(commandId);
  if (!command) {
    throw new Error('Command not found');
  }

  command.status = status;
  command.result = result;
  if (['COMPLETED', 'FAILED'].includes(status)) {
    command.completedAt = new Date();
  }

  await command.save();

  broadcastEvent('command-updated', command);
  return command;
};

const listCommands = async ({ machineId, limit = 20 }) => {
  const query = machineId ? { machineId } : {};
  return Command.find(query).sort({ createdAt: -1 }).limit(parseInt(limit, 10) || 20);
};

module.exports = {
  ALLOWLISTED_COMMANDS,
  createCommand,
  getPendingCommandsForAgent,
  updateCommandResult,
  listCommands,
};
