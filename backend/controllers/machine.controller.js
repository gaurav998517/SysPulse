const Machine = require('../models/Machine');
const {
  processHeartbeat,
  enrollMachine,
  rotateMachineKey,
  decommissionMachine,
} = require('../services/agent.service');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// POST /api/agent/heartbeat (Agent authenticated)
const postHeartbeat = async (req, res) => {
  try {
    const { machineId, hostname, operatingSystem, osVersion, ipAddress, agentVersion, systemInfo, agentDiagnostics } = req.body;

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
      osVersion,
      ipAddress,
      agentVersion,
      systemInfo,
      agentDiagnostics,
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

// GET /api/machines — returns ALL registered machines (both ONLINE and OFFLINE)
const getMachines = async (req, res) => {
  try {
    const { search, status, operatingSystem, page = 1, limit = 100 } = req.query;
    const query = {};

    if (status && status !== 'all') query.status = status;
    if (operatingSystem && operatingSystem !== 'all') query.operatingSystem = operatingSystem;
    if (search && search.trim()) {
      const rx = { $regex: escapeRegex(search.trim()), $options: 'i' };
      query.$or = [{ hostname: rx }, { machineId: rx }, { operatingSystem: rx }];
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 100));
    const skip = (pageNum - 1) * limitNum;

    const [machines, total] = await Promise.all([
      Machine.find(query).sort({ status: -1, lastHeartbeat: -1 }).skip(skip).limit(limitNum).lean(),
      Machine.countDocuments(query),
    ]);

    return res.status(200).json({
      success: true,
      data: machines,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        pages: Math.ceil(total / limitNum) || 1,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/machines/status
const getMachineStatus = async (req, res) => {
  try {
    const { machineId } = req.query;
    let machine = machineId
      ? await Machine.findOne({ machineId }).lean()
      : await Machine.findOne({ status: 'ONLINE' }).sort({ lastHeartbeat: -1 }).lean()
        || await Machine.findOne().sort({ lastHeartbeat: -1 }).lean();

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

// POST /api/machines/enroll (admin only) — register a new device & issue machine-bound token
const postEnrollMachine = async (req, res) => {
  try {
    const { machineId, hostname, operatingSystem } = req.body || {};
    const enrolledBy = req.user ? req.user.username : 'admin';
    const result = await enrollMachine({ machineId, hostname, operatingSystem, enrolledBy });

    return res.status(201).json({
      success: true,
      message: 'Device enrolled with machine-bound agent credential',
      data: result,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    return res.status(status).json({ success: false, message: error.message });
  }
};

// POST /api/machines/:machineId/rotate-key (admin only)
const postRotateKey = async (req, res) => {
  try {
    const result = await rotateMachineKey(req.params.machineId);
    if (!result) {
      return res.status(404).json({ success: false, message: `Machine '${req.params.machineId}' not found` });
    }
    return res.status(200).json({
      success: true,
      message: 'Machine-bound agent key rotated',
      data: result,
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
  postEnrollMachine,
  postRotateKey,
  deleteMachine,
};
