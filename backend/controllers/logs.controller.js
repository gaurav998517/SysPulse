const logService = require('../services/log.service');
const Machine = require('../models/Machine');
const Log = require('../models/Log');
const { getDBStatus } = require('../config/database');
const { getSocketDiagnostics } = require('../sockets/socket');

// POST /api/logs/batch (Agent authenticated)
const postLogsBatch = async (req, res) => {
  try {
    const { logs } = req.body;
    if (!logs || !Array.isArray(logs)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid payload: logs array is required',
      });
    }

    const result = await logService.ingestLogsBatch(logs);
    return res.status(201).json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error('Ingest logs error:', error);
    return res.status(500).json({ success: false, message: 'Failed to ingest log batch' });
  }
};

// GET /api/logs
const getLogs = async (req, res) => {
  try {
    const { machineId, source, severity, search, startDate, endDate, page, limit } = req.query;
    const result = await logService.getLogs({
      machineId,
      source,
      severity,
      search,
      startDate,
      endDate,
      page,
      limit,
    });

    return res.status(200).json({
      success: true,
      data: result.logs,
      pagination: result.pagination,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/logs/diagnostic-test (admin only) — End-to-end pipeline diagnostic event
const runDiagnosticLogTest = async (req, res) => {
  try {
    const { machineId } = req.body || {};

    let targetMachine = null;
    if (machineId) {
      targetMachine = await Machine.findOne({ machineId }).lean();
      if (!targetMachine) {
        return res.status(404).json({
          success: false,
          message: `Machine '${machineId}' is not registered`,
        });
      }
    } else {
      targetMachine =
        (await Machine.findOne({ status: 'ONLINE' }).sort({ lastHeartbeat: -1 }).lean()) ||
        (await Machine.findOne().sort({ lastHeartbeat: -1 }).lean());
    }

    if (!targetMachine) {
      return res.status(400).json({
        success: false,
        message: 'No registered machine found to attach diagnostic log',
      });
    }

    const triggeredBy = req.user ? req.user.username : 'admin';
    const now = new Date();
    const diagnosticLog = {
      machineId: targetMachine.machineId,
      source: 'application',
      severity: 'INFO',
      eventId: 'DIAG_TEST',
      message: `SYSPULSE_DIAGNOSTIC_TEST: Controlled end-to-end pipeline verification triggered by '${triggeredBy}' for ${targetMachine.hostname} (${targetMachine.machineId}) at ${now.toISOString()}`,
      timestamp: now.toISOString(),
      metadata: {
        isDiagnosticTest: true,
        triggeredBy,
      },
    };

    const result = await logService.ingestLogsBatch([diagnosticLog]);

    return res.status(201).json({
      success: true,
      message: 'Diagnostic test log ingested and emitted via Socket.IO',
      data: {
        machineId: targetMachine.machineId,
        hostname: targetMachine.hostname,
        operatingSystem: targetMachine.operatingSystem,
        ...result,
      },
    });
  } catch (error) {
    console.error('Diagnostic log test error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/logs/pipeline-status (authenticated)
const getPipelineStatus = async (req, res) => {
  try {
    const [machines, latestLog] = await Promise.all([
      Machine.find().sort({ lastHeartbeat: -1 }).lean(),
      Log.findOne().sort({ timestamp: -1 }).lean(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        database: getDBStatus(),
        socket: getSocketDiagnostics(),
        latestIngestedLogAt: latestLog?.timestamp || null,
        machines: machines.map((m) => ({
          machineId: m.machineId,
          hostname: m.hostname,
          operatingSystem: m.operatingSystem,
          status: m.status,
          lastHeartbeat: m.lastHeartbeat,
          agentDiagnostics: m.agentDiagnostics || null,
        })),
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  postLogsBatch,
  getLogs,
  runDiagnosticLogTest,
  getPipelineStatus,
};
