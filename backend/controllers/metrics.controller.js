const metricsService = require('../services/metrics.service');

// POST /api/metrics (Agent authenticated)
const postMetric = async (req, res) => {
  try {
    const { machineId, cpuUsage, ramUsage, diskUsage, diskDrives } = req.body;

    const hasAnyMetric =
      typeof cpuUsage === 'number' ||
      typeof ramUsage === 'number' ||
      typeof diskUsage === 'number' ||
      (Array.isArray(diskDrives) && diskDrives.length > 0);

    if (!machineId || !hasAnyMetric) {
      return res.status(400).json({
        success: false,
        message: 'Invalid payload: machineId and at least one valid metric (cpuUsage, ramUsage, diskUsage, or diskDrives) are required',
      });
    }

    const saved = await metricsService.saveMetric(req.body);
    return res.status(201).json({
      success: true,
      data: saved,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    if (status >= 500) console.error('Save metric error:', error);
    return res.status(status).json({ success: false, message: error.message });
  }
};

// GET /api/metrics/latest
const getLatest = async (req, res) => {
  try {
    const { machineId } = req.query;
    const latest = await metricsService.getLatestMetric(machineId);
    return res.status(200).json({
      success: true,
      data: latest,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/metrics/history
const getHistory = async (req, res) => {
  try {
    const { machineId, duration, limit } = req.query;
    const history = await metricsService.getMetricsHistory({ machineId, duration, limit });
    return res.status(200).json({
      success: true,
      data: history,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  postMetric,
  getLatest,
  getHistory,
};
