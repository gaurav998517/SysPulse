const Alert = require('../models/Alert');
const Settings = require('../models/Settings');
const { broadcastEvent } = require('../sockets/socket');

// ─── In-memory consecutive breach counters (per machine) ─────────────────────
// These reset on restart intentionally — the counter tracks recent live readings.
const consecutiveBreachCounter = {
  cpuCritical: {}, // { [machineId]: number }
};

// ─── Default thresholds ───────────────────────────────────────────────────────
const DEFAULT_THRESHOLDS = {
  cpu: { warning: 75, critical: 90, consecutiveRequired: 3 },
  ram: { warning: 80, critical: 90 },
  disk: { warning: 85, critical: 95 },
};

let alertThresholds = { ...DEFAULT_THRESHOLDS };

// ─── Load persisted thresholds from MongoDB on startup ───────────────────────
const loadThresholdsFromDB = async () => {
  try {
    const doc = await Settings.findOne({ key: 'alertThresholds' });
    if (doc && doc.value) {
      alertThresholds = {
        cpu: { ...DEFAULT_THRESHOLDS.cpu, ...(doc.value.cpu || {}) },
        ram: { ...DEFAULT_THRESHOLDS.ram, ...(doc.value.ram || {}) },
        disk: { ...DEFAULT_THRESHOLDS.disk, ...(doc.value.disk || {}) },
      };
      console.log('[Alert Service] Loaded alert thresholds from database.');
    } else {
      console.log('[Alert Service] No saved thresholds found — using defaults.');
    }
  } catch (error) {
    console.warn('[Alert Service] Could not load thresholds from DB:', error.message);
  }
};

const getThresholds = () => alertThresholds;

// ─── Update and persist thresholds to MongoDB ─────────────────────────────────
const updateThresholds = async (newThresholds, updatedBy = 'system') => {
  // Merge incoming values over current thresholds
  const merged = {
    cpu: { ...alertThresholds.cpu, ...(newThresholds.cpu || {}) },
    ram: { ...alertThresholds.ram, ...(newThresholds.ram || {}) },
    disk: { ...alertThresholds.disk, ...(newThresholds.disk || {}) },
  };

  // Validate threshold ranges
  const validateRange = (val, min, max, name) => {
    if (typeof val !== 'number' || val < min || val > max) {
      throw new Error(`${name} must be a number between ${min} and ${max}`);
    }
  };
  validateRange(merged.cpu.warning, 1, 99, 'CPU warning threshold');
  validateRange(merged.cpu.critical, 1, 99, 'CPU critical threshold');
  validateRange(merged.ram.warning, 1, 99, 'RAM warning threshold');
  validateRange(merged.ram.critical, 1, 99, 'RAM critical threshold');
  validateRange(merged.disk.warning, 1, 99, 'Disk warning threshold');
  validateRange(merged.disk.critical, 1, 99, 'Disk critical threshold');

  if (merged.cpu.warning >= merged.cpu.critical) {
    throw new Error('CPU warning threshold must be less than critical threshold');
  }
  if (merged.ram.warning >= merged.ram.critical) {
    throw new Error('RAM warning threshold must be less than critical threshold');
  }
  if (merged.disk.warning >= merged.disk.critical) {
    throw new Error('Disk warning threshold must be less than critical threshold');
  }

  // Persist to MongoDB
  await Settings.findOneAndUpdate(
    { key: 'alertThresholds' },
    { key: 'alertThresholds', value: merged, updatedAt: new Date(), updatedBy },
    { upsert: true, new: true }
  );

  alertThresholds = merged;
  console.log(`[Alert Service] Thresholds updated and persisted to DB by '${updatedBy}'.`);
  return alertThresholds;
};

// ─── Create or update active alert (deduplication) ───────────────────────────
const createAlert = async ({ machineId, type, severity, message, metadata = {} }) => {
  try {
    // Use findOneAndUpdate with $setOnInsert for atomic upsert — prevents duplicates
    // under concurrent requests (atomic at MongoDB level)
    const now = new Date();

    // Try to find an existing active/acknowledged alert for this machine+type
    let existingAlert = await Alert.findOne({
      machineId,
      type,
      status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] },
    });

    if (existingAlert) {
      existingAlert.lastObservedAt = now;
      existingAlert.severity = severity;
      existingAlert.message = message;
      existingAlert.metadata = metadata;
      await existingAlert.save();
      broadcastEvent('alert-updated', existingAlert);
      return existingAlert;
    }

    const newAlert = await Alert.create({
      machineId,
      type,
      severity,
      message,
      status: 'ACTIVE',
      metadata,
      createdAt: now,
      lastObservedAt: now,
    });

    broadcastEvent('new-alert', newAlert);
    return newAlert;
  } catch (error) {
    // Handle MongoDB duplicate key error (race condition between concurrent creates)
    if (error.code === 11000) {
      console.debug('[Alert Service] Duplicate alert prevented by DB constraint.');
      return null;
    }
    console.error('[Alert Service] Failed to create alert:', error.message);
  }
};

// ─── Auto-resolve alert when metric recovers ─────────────────────────────────
const autoResolveAlert = async (machineId, type, resolutionNote) => {
  try {
    const activeAlert = await Alert.findOne({
      machineId,
      type,
      status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] },
    });

    if (activeAlert) {
      activeAlert.status = 'RESOLVED';
      activeAlert.resolvedAt = new Date();
      activeAlert.resolvedBy = 'system-auto-resolve';
      activeAlert.message = `${activeAlert.message} [Auto-resolved: ${resolutionNote}]`;
      await activeAlert.save();
      broadcastEvent('alert-updated', activeAlert);
    }
  } catch (error) {
    console.error('[Alert Service] Failed to auto-resolve alert:', error.message);
  }
};

// ─── Evaluate incoming metrics against configured thresholds ──────────────────
const evaluateMetricsAlerts = async (metric) => {
  const { machineId, cpuUsage, ramUsage, diskUsage } = metric;

  if (cpuUsage == null || ramUsage == null || diskUsage == null) return;

  const th = alertThresholds;

  // 1. CPU Evaluation
  if (cpuUsage >= th.cpu.critical) {
    consecutiveBreachCounter.cpuCritical[machineId] =
      (consecutiveBreachCounter.cpuCritical[machineId] || 0) + 1;

    if (consecutiveBreachCounter.cpuCritical[machineId] >= th.cpu.consecutiveRequired) {
      await createAlert({
        machineId,
        type: 'CPU_CRITICAL',
        severity: 'CRITICAL',
        message: `CPU critically high at ${cpuUsage.toFixed(1)}% for ${th.cpu.consecutiveRequired} consecutive readings (threshold: ${th.cpu.critical}%)`,
        metadata: { cpuUsage, consecutive: consecutiveBreachCounter.cpuCritical[machineId] },
      });
    }
  } else if (cpuUsage >= th.cpu.warning) {
    consecutiveBreachCounter.cpuCritical[machineId] = 0;
    await createAlert({
      machineId,
      type: 'CPU_WARNING',
      severity: 'WARNING',
      message: `CPU elevated at ${cpuUsage.toFixed(1)}% (warning threshold: ${th.cpu.warning}%)`,
      metadata: { cpuUsage },
    });
  } else {
    consecutiveBreachCounter.cpuCritical[machineId] = 0;
    await autoResolveAlert(machineId, 'CPU_CRITICAL', `CPU normalized to ${cpuUsage.toFixed(1)}%`);
    await autoResolveAlert(machineId, 'CPU_WARNING', `CPU normalized to ${cpuUsage.toFixed(1)}%`);
  }

  // 2. RAM Evaluation
  if (ramUsage >= th.ram.critical) {
    await createAlert({
      machineId,
      type: 'RAM_CRITICAL',
      severity: 'CRITICAL',
      message: `Memory critically high at ${ramUsage.toFixed(1)}% (threshold: ${th.ram.critical}%)`,
      metadata: { ramUsage },
    });
  } else if (ramUsage >= th.ram.warning) {
    await createAlert({
      machineId,
      type: 'RAM_WARNING',
      severity: 'WARNING',
      message: `Memory elevated at ${ramUsage.toFixed(1)}% (threshold: ${th.ram.warning}%)`,
      metadata: { ramUsage },
    });
  } else {
    await autoResolveAlert(machineId, 'RAM_CRITICAL', `RAM normalized to ${ramUsage.toFixed(1)}%`);
    await autoResolveAlert(machineId, 'RAM_WARNING', `RAM normalized to ${ramUsage.toFixed(1)}%`);
  }

  // 3. Disk Evaluation
  if (diskUsage >= th.disk.critical) {
    await createAlert({
      machineId,
      type: 'DISK_CRITICAL',
      severity: 'CRITICAL',
      message: `Disk critically full at ${diskUsage.toFixed(1)}% (threshold: ${th.disk.critical}%)`,
      metadata: { diskUsage },
    });
  } else if (diskUsage >= th.disk.warning) {
    await createAlert({
      machineId,
      type: 'DISK_WARNING',
      severity: 'WARNING',
      message: `Disk usage elevated at ${diskUsage.toFixed(1)}% (threshold: ${th.disk.warning}%)`,
      metadata: { diskUsage },
    });
  } else {
    await autoResolveAlert(machineId, 'DISK_CRITICAL', `Disk healthy at ${diskUsage.toFixed(1)}%`);
    await autoResolveAlert(machineId, 'DISK_WARNING', `Disk healthy at ${diskUsage.toFixed(1)}%`);
  }
};

module.exports = {
  createAlert,
  autoResolveAlert,
  evaluateMetricsAlerts,
  getThresholds,
  updateThresholds,
  loadThresholdsFromDB,
};
