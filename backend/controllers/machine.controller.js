const Machine = require('../models/Machine');
const { processHeartbeat } = require('../services/agent.service');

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
    });
  } catch (error) {
    console.error('Heartbeat error:', error);
    return res.status(500).json({ success: false, message: error.message });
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
    const machine = await Machine.findOne().sort({ lastHeartbeat: -1 });
    if (!machine) {
      return res.status(200).json({
        success: true,
        data: {
          status: 'OFFLINE',
          hostname: 'No Agent Registered',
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

module.exports = {
  postHeartbeat,
  getMachines,
  getMachineStatus,
};
