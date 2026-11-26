const Alert = require('../models/Alert');
const Machine = require('../models/Machine');
const { broadcastEvent } = require('../sockets/socket');

// Escape regex special characters for safe search
const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Enrich a list of alert documents with authoritative Machine identity fields.
 * Never drops an alert if its Machine record is missing — falls back to 'Unknown Machine'.
 */
const enrichAlertsWithMachine = async (alerts) => {
  if (!alerts || alerts.length === 0) return [];
  const machineIds = [...new Set(alerts.map((a) => a.machineId).filter(Boolean))];
  const machines = await Machine.find({ machineId: { $in: machineIds } }).lean();
  const machineMap = new Map(machines.map((m) => [m.machineId, m]));

  return alerts.map((a) => {
    const machine = machineMap.get(a.machineId);
    const meta = a.metadata || {};
    const metricValue =
      meta.diskUsage ?? meta.cpuUsage ?? meta.ramUsage ?? meta.measuredValue ?? null;
    const threshold =
      a.severity === 'CRITICAL'
        ? (meta.criticalThreshold ?? null)
        : (meta.warningThreshold ?? null);

    return {
      ...a,
      hostname: machine?.hostname || a.hostname || 'Unknown Machine',
      operatingSystem: machine?.operatingSystem || a.operatingSystem || 'Unknown',
      machineStatus: machine?.status || 'OFFLINE',
      alertType: a.type,
      diskMount: a.mount || meta.mount || null,
      metricValue,
      threshold,
    };
  });
};

// GET /api/alerts
const getAlerts = async (req, res) => {
  try {
    const {
      severity,
      status,
      type,
      machineId,
      hostname,
      operatingSystem,
      startDate,
      endDate,
      page = 1,
      limit = 50,
    } = req.query;

    const query = {};

    if (severity && severity !== 'all') query.severity = severity;
    if (status && status !== 'all') query.status = status;
    if (type && type !== 'all') query.type = type;
    if (machineId && machineId !== 'all') query.machineId = machineId;

    // Filter by hostname or operatingSystem via Machine lookup + stored alert fields
    if ((hostname && hostname.trim()) || (operatingSystem && operatingSystem !== 'all')) {
      const machineFilter = {};
      if (hostname && hostname.trim()) {
        machineFilter.hostname = { $regex: escapeRegex(hostname.trim()), $options: 'i' };
      }
      if (operatingSystem && operatingSystem !== 'all') {
        machineFilter.operatingSystem = operatingSystem;
      }
      const matchedMachines = await Machine.find(machineFilter, { machineId: 1 }).lean();
      const matchedIds = matchedMachines.map((m) => m.machineId);

      if (query.machineId) {
        if (!matchedIds.includes(query.machineId)) {
          // Intersection is empty
          query.machineId = '__none__';
        }
      } else {
        const orClauses = [{ machineId: { $in: matchedIds } }];
        if (hostname && hostname.trim()) {
          orClauses.push({ hostname: { $regex: escapeRegex(hostname.trim()), $options: 'i' } });
        }
        if (operatingSystem && operatingSystem !== 'all') {
          orClauses.push({ operatingSystem });
        }
        query.$or = orClauses;
      }
    }

    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;

    const [rawAlerts, total, counts] = await Promise.all([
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

    const enrichedAlerts = await enrichAlertsWithMachine(rawAlerts);

    return res.status(200).json({
      success: true,
      data: enrichedAlerts,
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
    const [enriched] = await enrichAlertsWithMachine([alert]);
    return res.status(200).json({ success: true, data: enriched });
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

    const [enriched] = await enrichAlertsWithMachine([alert.toObject()]);
    broadcastEvent('alert-updated', enriched);
    return res.status(200).json({ success: true, message: 'Alert acknowledged', data: enriched });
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
    alert.resolvedBy = req.user ? req.user.username : 'admin';
    await alert.save();

    const [enriched] = await enrichAlertsWithMachine([alert.toObject()]);
    broadcastEvent('alert-updated', enriched);
    return res.status(200).json({ success: true, message: 'Alert resolved', data: enriched });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getAlerts,
  getAlertById,
  acknowledgeAlert,
  resolveAlert,
  enrichAlertsWithMachine,
};
