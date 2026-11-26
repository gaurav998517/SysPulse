const commandService = require('../services/command.service');

// POST /api/commands (Admin only)
const requestCommand = async (req, res) => {
  try {
    const { machineId, commandType, params } = req.body;

    if (!machineId || !commandType) {
      return res.status(400).json({
        success: false,
        message: 'machineId and commandType are required',
      });
    }

    const command = await commandService.createCommand({
      machineId,
      commandType,
      requestedBy: req.user ? req.user.username : 'admin',
      params: params || {},
    });

    return res.status(201).json({
      success: true,
      message: `Command '${commandType}' submitted successfully`,
      data: command,
    });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
};

// GET /api/agent/commands/pending (Agent authenticated)
const getPendingCommands = async (req, res) => {
  try {
    const { machineId } = req.query;
    if (!machineId) {
      return res.status(400).json({ success: false, message: 'machineId query parameter is required' });
    }

    const pending = await commandService.getPendingCommandsForAgent(machineId);
    return res.status(200).json({
      success: true,
      data: pending,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/agent/commands/:id/result (Agent authenticated)
const postCommandResult = async (req, res) => {
  try {
    const { status, result } = req.body;

    if (!status) {
      return res.status(400).json({ success: false, message: 'status is required' });
    }

    const updated = await commandService.updateCommandResult(req.params.id, {
      status,
      result: result || {},
    });

    return res.status(200).json({
      success: true,
      data: updated,
    });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
};

// GET /api/commands (Dashboard)
const getCommands = async (req, res) => {
  try {
    const { machineId, limit } = req.query;
    const commands = await commandService.listCommands({ machineId, limit });
    return res.status(200).json({
      success: true,
      data: commands,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  requestCommand,
  getPendingCommands,
  postCommandResult,
  getCommands,
};
