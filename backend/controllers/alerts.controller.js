const Alert = require('../models/Alert');
const { broadcastEvent } = require('../sockets/socket');

// GET /api/alerts
const getAlerts = async (req, res) => {
  try {
    const { severity, status, machineId, limit = 50 } = req.query;
    const query = {};

    if (severity && severity !== 'all') query.severity = severity;
    if (status && status !== 'all') query.status = status;
    if (machineId) query.machineId = machineId;

    const alerts = await Alert.find(query)
      .sort({ createdAt: -1 })
      .limit(parseInt(limit, 10) || 50);

    const counts = {
      active: await Alert.countDocuments({ status: 'ACTIVE' }),
      critical: await Alert.countDocuments({ severity: 'CRITICAL', status: 'ACTIVE' }),
      acknowledged: await Alert.countDocuments({ status: 'ACKNOWLEDGED' }),
      resolved: await Alert.countDocuments({ status: 'RESOLVED' }),
    };

    return res.status(200).json({
      success: true,
      data: alerts,
      counts,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/alerts/:id
const getAlertById = async (req, res) => {
  try {
    const alert = await Alert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({ success: false, message: 'Alert not found' });
    }
    return res.status(200).json({ success: true, data: alert });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/alerts/:id/acknowledge
const acknowledgeAlert = async (req, res) => {
  try {
    const alert = await Alert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({ success: false, message: 'Alert not found' });
    }

    alert.status = 'ACKNOWLEDGED';
    alert.acknowledgedAt = new Date();
    alert.acknowledgedBy = req.user ? req.user.username : 'admin';
    await alert.save();

    broadcastEvent('alert-updated', alert);

    return res.status(200).json({
      success: true,
      message: 'Alert acknowledged',
      data: alert,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/alerts/:id/resolve
const resolveAlert = async (req, res) => {
  try {
    const alert = await Alert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({ success: false, message: 'Alert not found' });
    }

    alert.status = 'RESOLVED';
    alert.resolvedAt = new Date();
    await alert.save();

    broadcastEvent('alert-updated', alert);

    return res.status(200).json({
      success: true,
      message: 'Alert resolved',
      data: alert,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getAlerts,
  getAlertById,
  acknowledgeAlert,
  resolveAlert,
};
