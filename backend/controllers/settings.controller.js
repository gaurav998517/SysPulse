const { getThresholds, updateThresholds } = require('../services/alert.service');

const getThresholdSettings = (req, res) => {
  return res.status(200).json({
    success: true,
    data: getThresholds(),
    retentionDays: 7,
    heartbeatIntervalSec: 15,
    offlineTimeoutSec: 45,
    metricsIntervalSec: 5,
  });
};

const updateThresholdSettings = (req, res) => {
  try {
    const updated = updateThresholds(req.body);
    return res.status(200).json({
      success: true,
      message: 'Thresholds updated successfully',
      data: updated,
    });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
};

module.exports = {
  getThresholdSettings,
  updateThresholdSettings,
};
