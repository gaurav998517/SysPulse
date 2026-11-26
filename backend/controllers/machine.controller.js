const Machine = require('../models/Machine');
const { processHeartbeat, decommissionMachine } = require('../services/agent.service');

// POST /api/agent/heartbeat (Agent authenticated)
const postHeartbeat = async (req, res) => {
  try {
    const { machineId, hostname, operatingSystem, systemInfo } = req.body;

    if (!machineId) {
      return res.status(400).json({
        success: false,
        message: 'machineId is required in heartbeat payload',
      });
    }

    const machine = await processHeartbeat({
      machineId,
      hostname,
      operatingSystem,
      systemInfo,
    });

    return res.status(200).json({
      success: true,
      message: 'Heartbeat acknowledged',
      machineStatus: machine.status,
      operatingSystem: machine.operatingSystem,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    if (status >= 500) console.error('Heartbeat error:', error);
    return res.status(status).json({ success: false, message: error.message });
  }
};

// GET /api/machines
const getMachines = async (req, res) => {
  try {
    const machines = await Machine.find().sort({ lastHeartbeat: -1 });
    return res.status(200).json({
      success: true,
      data: machines,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/machines/status
const getMachineStatus = async (req, res) => {
  try {
    const { machineId } = req.query;
    // Prefer explicit machineId, otherwise prefer ONLINE machine, then most recent
    let machine = machineId
      ? await Machine.findOne({ machineId })
      : await Machine.findOne({ status: 'ONLINE' }).sort({ lastHeartbeat: -1 })
        || await Machine.findOne().sort({ lastHeartbeat: -1 });

    if (!machine) {
      return res.status(200).json({
        success: true,
        data: {
          status: 'OFFLINE',
          hostname: 'No Agent Registered',
          operatingSystem: 'Unknown',
          lastHeartbeat: null,
        },
      });
    }

    return res.status(200).json({
      success: true,
      data: machine,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// DELETE /api/machines/:machineId (admin only)
const deleteMachine = async (req, res) => {
  try {
    const { machineId } = req.params;
    if (!machineId) {
      return res.status(400).json({ success: false, message: 'machineId is required' });
    }

    const removedBy = req.user ? req.user.username : 'admin';
    const removed = await decommissionMachine(machineId, removedBy);

    if (!removed) {
      return res.status(404).json({ success: false, message: `Machine '${machineId}' not found` });
    }

    return res.status(200).json({
      success: true,
      message: `Machine '${machineId}' decommissioned successfully`,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  postHeartbeat,
  getMachines,
  getMachineStatus,
  deleteMachine,
};
