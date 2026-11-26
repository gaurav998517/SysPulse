const Metric = require('../models/Metric');
const Machine = require('../models/Machine');
const { broadcastEvent } = require('../sockets/socket');
const { evaluateMetricsAlerts } = require('./alert.service');

const MAX_HISTORY_LIMIT = 1000;

const saveMetric = async (metricData) => {
  const metric = new Metric(metricData);
  await metric.save();

  // Keep machine lastHeartbeat & status in sync
  await Machine.findOneAndUpdate(
    { machineId: metricData.machineId },
    { lastHeartbeat: new Date(), status: 'ONLINE' },
    { upsert: false }
  );

  // Evaluate thresholds & generate alerts
  await evaluateMetricsAlerts(metric);

  // Real-time broadcast
  broadcastEvent('new-metrics', metric);

  return metric;
};

const getLatestMetric = async (machineId) => {
  const filter = machineId ? { machineId } : {};
  return Metric.findOne(filter).sort({ timestamp: -1 }).lean();
};

const getMetricsHistory = async ({ machineId, duration = '1h', limit = 100 }) => {
  const now = new Date();
  let startTime;

  switch (duration) {
    case '10m': startTime = new Date(now.getTime() - 10 * 60 * 1000); break;
    case '1h':  startTime = new Date(now.getTime() - 60 * 60 * 1000); break;
    case '24h': startTime = new Date(now.getTime() - 24 * 60 * 60 * 1000); break;
    case '7d':  startTime = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000); break;
    default:    startTime = new Date(now.getTime() - 60 * 60 * 1000);
  }

  const query = { timestamp: { $gte: startTime } };
  if (machineId) query.machineId = machineId;

  // Enforce a hard maximum on returned rows to protect against large queries
  const safeLimit = Math.min(
    Math.max(1, parseInt(limit, 10) || 100),
    MAX_HISTORY_LIMIT
  );

  return Metric.find(query)
    .sort({ timestamp: 1 })
    .limit(safeLimit)
    .lean();
};

module.exports = {
  saveMetric,
  getLatestMetric,
  getMetricsHistory,
};
