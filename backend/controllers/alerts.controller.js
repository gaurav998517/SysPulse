const Alert = require('../models/Alert');
const { broadcastEvent } = require('../sockets/socket');

// GET /api/alerts
const getAlerts = async (req, res) => {
  try {
    const { severity, status, machineId, page = 1, limit = 50 } = req.query;
    const query = {};

    if (severity && severity !== 'all') query.severity = severity;
    if (status && status !== 'all') query.status = status;
    if (machineId) query.machineId = machineId;

    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10)));
    const skip = (pageNum - 1) * limitNum;

    const [alerts, total, counts] = await Promise.all([
      Alert.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean(),
      Alert.countDocuments(query),
      Promise.all([
        Alert.countDocuments({ status: 'ACTIVE' }),
        Alert.countDocuments({ severity: 'CRITICAL', status: 'ACTIVE' }),
        Alert.countDocuments({ status: 'ACKNOWLEDGED' }),
        Alert.countDocuments({ status: 'RESOLVED' }),
      ]).then(([active, critical, acknowledged, resolved]) => ({
        active, critical, acknowledged, resolved,
      })),
    ]);

    return res.status(200).json({
      success: true,
      data: alerts,
      counts,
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

// GET /api/alerts/:id
const getAlertById = async (req, res) => {
  try {
    const alert = await Alert.findById(req.params.id).lean();
    if (!alert) {
      return res.status(404).json({ success: false, message: 'Alert not found' });
    }
    return res.status(200).json({ success: true, data: alert });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/alerts/:id/acknowledge (admin only)
const acknowledgeAlert = async (req, res) => {
  try {
    const alert = await Alert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({ success: false, message: 'Alert not found' });
    }
    if (alert.status === 'RESOLVED') {
      return res.status(400).json({ success: false, message: 'Cannot acknowledge an already resolved alert' });
    }

    alert.status = 'ACKNOWLEDGED';
    alert.acknowledgedAt = new Date();
    alert.acknowledgedBy = req.user ? req.user.username : 'admin';
    await alert.save();

    broadcastEvent('alert-updated', alert);
    return res.status(200).json({ success: true, message: 'Alert acknowledged', data: alert });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/alerts/:id/resolve (admin only)
const resolveAlert = async (req, res) => {
  try {
    const alert = await Alert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({ success: false, message: 'Alert not found' });
    }

    alert.status = 'RESOLVED';
    alert.resolvedAt = new Date();
    alert.resolvedBy = req.user ? req.user.username : 'admin'; // Track who resolved it
    await alert.save();

    broadcastEvent('alert-updated', alert);
    return res.status(200).json({ success: true, message: 'Alert resolved', data: alert });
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
