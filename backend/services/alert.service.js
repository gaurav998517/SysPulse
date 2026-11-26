const Alert = require('../models/Alert');
const { broadcastEvent } = require('../sockets/socket');

// In-memory tracker for consecutive metric breaches (e.g., CPU requires 3 consecutive readings)
const consecutiveBreachCounter = {
  cpuCritical: {}, // { machineId: count }
};

// Configurable thresholds with defaults
let alertThresholds = {
  cpu: { warning: 75, critical: 90, consecutiveRequired: 3 },
  ram: { warning: 80, critical: 90 },
  disk: { warning: 85, critical: 95 },
};

const getThresholds = () => alertThresholds;

const updateThresholds = (newThresholds) => {
  alertThresholds = {
    cpu: { ...alertThresholds.cpu, ...(newThresholds.cpu || {}) },
    ram: { ...alertThresholds.ram, ...(newThresholds.ram || {}) },
    disk: { ...alertThresholds.disk, ...(newThresholds.disk || {}) },
  };
  return alertThresholds;
};

// Create or update active alert
const createAlert = async ({ machineId, type, severity, message, metadata = {} }) => {
  try {
    // Check if an ACTIVE or ACKNOWLEDGED alert already exists for this machine and type
    let existingAlert = await Alert.findOne({
      machineId,
      type,
      status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] },
    });

    if (existingAlert) {
      existingAlert.lastObservedAt = new Date();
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
      createdAt: new Date(),
      lastObservedAt: new Date(),
    });

    broadcastEvent('new-alert', newAlert);
    return newAlert;
  } catch (error) {
    console.error('[Alert Service Error] Failed to create alert:', error.message);
  }
};

// Auto-resolve active alert when metric recovers to healthy state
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
      activeAlert.message = `${activeAlert.message} (Auto-resolved: ${resolutionNote})`;
      await activeAlert.save();

      broadcastEvent('alert-updated', activeAlert);
    }
  } catch (error) {
    console.error('[Alert Service Error] Failed to auto-resolve alert:', error.message);
  }
};

// Evaluate metrics against thresholds
const evaluateMetricsAlerts = async (metric) => {
  const { machineId, cpuUsage, ramUsage, diskUsage } = metric;
  const th = alertThresholds;

  // 1. CPU Evaluation
  if (cpuUsage >= th.cpu.critical) {
    consecutiveBreachCounter.cpuCritical[machineId] = (consecutiveBreachCounter.cpuCritical[machineId] || 0) + 1;
    if (consecutiveBreachCounter.cpuCritical[machineId] >= th.cpu.consecutiveRequired) {
      await createAlert({
        machineId,
        type: 'CPU_CRITICAL',
        severity: 'CRITICAL',
        message: `CPU usage critically high at ${cpuUsage.toFixed(1)}% for ${th.cpu.consecutiveRequired} consecutive readings`,
        metadata: { cpuUsage, consecutive: consecutiveBreachCounter.cpuCritical[machineId] },
      });
    }
  } else if (cpuUsage >= th.cpu.warning) {
    consecutiveBreachCounter.cpuCritical[machineId] = 0;
    await createAlert({
      machineId,
      type: 'CPU_WARNING',
      severity: 'WARNING',
      message: `CPU usage warning at ${cpuUsage.toFixed(1)}% (Threshold: ${th.cpu.warning}%)`,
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
      message: `Memory utilization critically high at ${ramUsage.toFixed(1)}% (Threshold: ${th.ram.critical}%)`,
      metadata: { ramUsage },
    });
  } else if (ramUsage >= th.ram.warning) {
    await createAlert({
      machineId,
      type: 'RAM_WARNING',
      severity: 'WARNING',
      message: `Memory utilization elevated at ${ramUsage.toFixed(1)}% (Threshold: ${th.ram.warning}%)`,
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
      message: `Disk storage critically low! Primary volume used at ${diskUsage.toFixed(1)}%`,
      metadata: { diskUsage },
    });
  } else if (diskUsage >= th.disk.warning) {
    await createAlert({
      machineId,
      type: 'DISK_WARNING',
      severity: 'WARNING',
      message: `Disk usage warning: Primary volume used at ${diskUsage.toFixed(1)}%`,
      metadata: { diskUsage },
    });
  } else {
    await autoResolveAlert(machineId, 'DISK_CRITICAL', `Disk space healthy at ${diskUsage.toFixed(1)}%`);
    await autoResolveAlert(machineId, 'DISK_WARNING', `Disk space healthy at ${diskUsage.toFixed(1)}%`);
  }
};

module.exports = {
  createAlert,
  autoResolveAlert,
  evaluateMetricsAlerts,
  getThresholds,
  updateThresholds,
};
