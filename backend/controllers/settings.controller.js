const { getThresholds, updateThresholds } = require('../services/alert.service');

// GET /api/settings/thresholds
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

// PUT /api/settings/thresholds (admin only)
const updateThresholdSettings = async (req, res) => {
  try {
    const updatedBy = req.user ? req.user.username : 'admin';
    const { thresholds, reevaluation } = await updateThresholds(req.body, updatedBy);
    return res.status(200).json({
      success: true,
      message: 'Alert thresholds updated, persisted, and reevaluated across registered machines',
      data: thresholds,
      reevaluation,
    });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
};

module.exports = {
  getThresholdSettings,
  updateThresholdSettings,
};
