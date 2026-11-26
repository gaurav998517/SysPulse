const logService = require('../services/log.service');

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
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/logs
const getLogs = async (req, res) => {
  try {
    const { machineId, source, severity, search, page, limit } = req.query;
    const result = await logService.getLogs({
      machineId,
      source,
      severity,
      search,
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

module.exports = {
  postLogsBatch,
  getLogs,
};
