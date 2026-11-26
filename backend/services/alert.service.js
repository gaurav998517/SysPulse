const Alert = require('../models/Alert');
const Settings = require('../models/Settings');
const Machine = require('../models/Machine');
const Metric = require('../models/Metric');
const { broadcastEvent } = require('../sockets/socket');

// ─── In-memory consecutive breach counters (per machine) ─────────────────────
const consecutiveBreachCounter = {
  cpuCritical: {}, // { [machineId]: number }
};

// ─── Default thresholds ───────────────────────────────────────────────────────
const DEFAULT_THRESHOLDS = {
  cpu: { warning: 75, critical: 90, consecutiveRequired: 3 },
  ram: { warning: 80, critical: 90 },
  disk: { warning: 85, critical: 95 },
};

let alertThresholds = {
  cpu: { ...DEFAULT_THRESHOLDS.cpu },
  ram: { ...DEFAULT_THRESHOLDS.ram },
  disk: { ...DEFAULT_THRESHOLDS.disk },
};

// Synthetic/utility mounts to ignore as defense-in-depth on the backend
const EXCLUDED_DISK_MOUNTS = new Set([
  '/System/Volumes/VM',
  '/System/Volumes/Preboot',
  '/System/Volumes/Update',
  '/System/Volumes/xarts',
  '/System/Volumes/iSCPreboot',
  '/System/Volumes/Hardware',
  '/System/Volumes/Baseband',
  '/Volumes/Recovery',
  '/dev',
]);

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
      alertThresholds = {
        cpu: { ...DEFAULT_THRESHOLDS.cpu },
        ram: { ...DEFAULT_THRESHOLDS.ram },
        disk: { ...DEFAULT_THRESHOLDS.disk },
      };
      console.log('[Alert Service] No saved thresholds found — using defaults.');
    }
  } catch (error) {
    console.warn('[Alert Service] Could not load thresholds from DB:', error.message);
  }
};

const getThresholds = () => alertThresholds;

// ─── Resolve authoritative machine identity from Machine collection ──────────
const resolveMachineIdentity = async (machineId) => {
  try {
    const machine = await Machine.findOne({ machineId }).lean();
    if (machine) {
      return {
        hostname: machine.hostname || 'Unknown Machine',
        operatingSystem: machine.operatingSystem || 'Unknown',
        machineStatus: machine.status || 'OFFLINE',
      };
    }
  } catch (err) {
    // Fallback gracefully — never hide an alert if Machine lookup fails
  }
  return {
    hostname: 'Unknown Machine',
    operatingSystem: 'Unknown',
    machineStatus: 'OFFLINE',
  };
};

// ─── Create or update active alert (atomic upsert + deduplication) ───────────
const createAlert = async ({ machineId, type, mount = null, severity, message, metadata = {} }) => {
  const normalizedMount = mount || null;
  const now = new Date();
  const machineIdentity = await resolveMachineIdentity(machineId);
  const enrichedMetadata = {
    ...metadata,
    machineId,
    hostname: machineIdentity.hostname,
    operatingSystem: machineIdentity.operatingSystem,
  };

  try {
    const filter = {
      machineId,
      type,
      mount: normalizedMount,
      status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] },
    };

    const existing = await Alert.findOne(filter);
    if (existing) {
      existing.lastObservedAt = now;
      existing.severity = severity;
      existing.message = message;
      existing.metadata = enrichedMetadata;
      existing.hostname = machineIdentity.hostname;
      existing.operatingSystem = machineIdentity.operatingSystem;
      await existing.save();
      const payload = {
        ...(existing.toObject ? existing.toObject() : existing),
        machineStatus: machineIdentity.machineStatus,
      };
      broadcastEvent('alert-updated', payload);
      return existing;
    }

    const created = await Alert.findOneAndUpdate(
      filter,
      {
        $set: {
          lastObservedAt: now,
          severity,
          message,
          metadata: enrichedMetadata,
          hostname: machineIdentity.hostname,
          operatingSystem: machineIdentity.operatingSystem,
        },
        $setOnInsert: {
          machineId,
          type,
          mount: normalizedMount,
          status: 'ACTIVE',
          createdAt: now,
        },
      },
      { upsert: true, new: true }
    );

    const payload = {
      ...(created?.toObject ? created.toObject() : created),
      machineStatus: machineIdentity.machineStatus,
    };
    const isNew = created && created.createdAt && Math.abs(created.createdAt.getTime() - now.getTime()) < 50;
    broadcastEvent(isNew ? 'new-alert' : 'alert-updated', payload);
    return created;
  } catch (error) {
    if (error.code === 11000) {
      // Concurrent insert raced — update the winning document instead
      const winner = await Alert.findOneAndUpdate(
        {
          machineId,
          type,
          mount: normalizedMount,
          status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] },
        },
        {
          $set: {
            lastObservedAt: now,
            severity,
            message,
            metadata: enrichedMetadata,
            hostname: machineIdentity.hostname,
            operatingSystem: machineIdentity.operatingSystem,
          },
        },
        { new: true }
      );
      if (winner) {
        const payload = {
          ...(winner.toObject ? winner.toObject() : winner),
          machineStatus: machineIdentity.machineStatus,
        };
        broadcastEvent('alert-updated', payload);
      }
      return winner;
    }
    console.error('[Alert Service] Failed to create alert:', error.message);
    return null;
  }
};

// ─── Auto-resolve alert when metric recovers ─────────────────────────────────
const autoResolveAlert = async (machineId, type, resolutionNote, mount = null) => {
  try {
    const normalizedMount = mount || null;
    const activeAlert = await Alert.findOne({
      machineId,
      type,
      mount: normalizedMount,
      status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] },
    });

    if (activeAlert) {
      activeAlert.status = 'RESOLVED';
      activeAlert.resolvedAt = new Date();
      activeAlert.resolvedBy = 'system-auto-resolve';
      // Preserve acknowledgedAt & acknowledgedBy history
      if (!activeAlert.message.includes('[Auto-resolved:')) {
        activeAlert.message = `${activeAlert.message} [Auto-resolved: ${resolutionNote}]`;
      }
      await activeAlert.save();
      broadcastEvent('alert-updated', activeAlert);
      return activeAlert;
    }
    return null;
  } catch (error) {
    console.error('[Alert Service] Failed to auto-resolve alert:', error.message);
    return null;
  }
};

// ─── Evaluate a single disk volume ───────────────────────────────────────────
const evaluateSingleDiskVolume = async (machineId, mount, usePercent, th, role = 'unknown') => {
  if (typeof usePercent !== 'number' || Number.isNaN(usePercent)) return;

  const baseMetadata = {
    machineId,
    metricType: 'DISK',
    mount,
    role,
    diskUsage: usePercent,
    warningThreshold: th.disk.warning,
    criticalThreshold: th.disk.critical,
  };

  if (usePercent >= th.disk.critical) {
    await autoResolveAlert(machineId, 'DISK_WARNING', `Escalated to critical (${usePercent.toFixed(1)}%)`, mount);
    await createAlert({
      machineId,
      type: 'DISK_CRITICAL',
      mount,
      severity: 'CRITICAL',
      message: `Disk volume '${mount}' critically full at ${usePercent.toFixed(1)}% (threshold: ${th.disk.critical}%)`,
      metadata: baseMetadata,
    });
  } else if (usePercent >= th.disk.warning) {
    await autoResolveAlert(machineId, 'DISK_CRITICAL', `Recovered below critical to ${usePercent.toFixed(1)}%`, mount);
    await createAlert({
      machineId,
      type: 'DISK_WARNING',
      mount,
      severity: 'WARNING',
      message: `Disk volume '${mount}' usage elevated at ${usePercent.toFixed(1)}% (warning threshold: ${th.disk.warning}%)`,
      metadata: baseMetadata,
    });
  } else {
    await autoResolveAlert(machineId, 'DISK_CRITICAL', `Disk '${mount}' healthy at ${usePercent.toFixed(1)}%`, mount);
    await autoResolveAlert(machineId, 'DISK_WARNING', `Disk '${mount}' healthy at ${usePercent.toFixed(1)}%`, mount);
  }
};

// ─── Evaluate incoming metrics against configured thresholds ──────────────────
const evaluateMetricsAlerts = async (metric) => {
  if (!metric || !metric.machineId) return;

  const { machineId, cpuUsage, ramUsage, diskUsage, diskDrives } = metric;
  const th = alertThresholds;

  // 1. CPU Evaluation (independent — runs whenever cpuUsage is a valid number)
  if (typeof cpuUsage === 'number' && !Number.isNaN(cpuUsage)) {
    const cpuMeta = {
      machineId,
      metricType: 'CPU',
      cpuUsage,
      warningThreshold: th.cpu.warning,
      criticalThreshold: th.cpu.critical,
    };

    if (cpuUsage >= th.cpu.critical) {
      consecutiveBreachCounter.cpuCritical[machineId] =
        (consecutiveBreachCounter.cpuCritical[machineId] || 0) + 1;

      if (consecutiveBreachCounter.cpuCritical[machineId] >= th.cpu.consecutiveRequired) {
        await autoResolveAlert(machineId, 'CPU_WARNING', `Escalated to critical (${cpuUsage.toFixed(1)}%)`);
        await createAlert({
          machineId,
          type: 'CPU_CRITICAL',
          severity: 'CRITICAL',
          message: `CPU critically high at ${cpuUsage.toFixed(1)}% for ${th.cpu.consecutiveRequired} consecutive readings (threshold: ${th.cpu.critical}%)`,
          metadata: { ...cpuMeta, consecutive: consecutiveBreachCounter.cpuCritical[machineId] },
        });
      }
    } else if (cpuUsage >= th.cpu.warning) {
      consecutiveBreachCounter.cpuCritical[machineId] = 0;
      await autoResolveAlert(machineId, 'CPU_CRITICAL', `CPU recovered below critical to ${cpuUsage.toFixed(1)}%`);
      await createAlert({
        machineId,
        type: 'CPU_WARNING',
        severity: 'WARNING',
        message: `CPU elevated at ${cpuUsage.toFixed(1)}% (warning threshold: ${th.cpu.warning}%)`,
        metadata: cpuMeta,
      });
    } else {
      consecutiveBreachCounter.cpuCritical[machineId] = 0;
      await autoResolveAlert(machineId, 'CPU_CRITICAL', `CPU normalized to ${cpuUsage.toFixed(1)}%`);
      await autoResolveAlert(machineId, 'CPU_WARNING', `CPU normalized to ${cpuUsage.toFixed(1)}%`);
    }
  }

  // 2. RAM Evaluation (independent — runs whenever ramUsage is a valid number)
  if (typeof ramUsage === 'number' && !Number.isNaN(ramUsage)) {
    const ramMeta = {
      machineId,
      metricType: 'RAM',
      ramUsage,
      warningThreshold: th.ram.warning,
      criticalThreshold: th.ram.critical,
    };

    if (ramUsage >= th.ram.critical) {
      await autoResolveAlert(machineId, 'RAM_WARNING', `Escalated to critical (${ramUsage.toFixed(1)}%)`);
      await createAlert({
        machineId,
        type: 'RAM_CRITICAL',
        severity: 'CRITICAL',
        message: `Memory critically high at ${ramUsage.toFixed(1)}% (threshold: ${th.ram.critical}%)`,
        metadata: ramMeta,
      });
    } else if (ramUsage >= th.ram.warning) {
      await autoResolveAlert(machineId, 'RAM_CRITICAL', `RAM recovered below critical to ${ramUsage.toFixed(1)}%`);
      await createAlert({
        machineId,
        type: 'RAM_WARNING',
        severity: 'WARNING',
        message: `Memory elevated at ${ramUsage.toFixed(1)}% (warning threshold: ${th.ram.warning}%)`,
        metadata: ramMeta,
      });
    } else {
      await autoResolveAlert(machineId, 'RAM_CRITICAL', `RAM normalized to ${ramUsage.toFixed(1)}%`);
      await autoResolveAlert(machineId, 'RAM_WARNING', `RAM normalized to ${ramUsage.toFixed(1)}%`);
    }
  }

  // 3. Disk Evaluation (independent — evaluates every relevant volume separately)
  if (Array.isArray(diskDrives) && diskDrives.length > 0) {
    const evaluatedMounts = new Set();
    for (const drive of diskDrives) {
      if (!drive || !drive.mount) continue;
      if (EXCLUDED_DISK_MOUNTS.has(drive.mount) || drive.mount.startsWith('/System/Volumes/Update/')) continue;
      if (evaluatedMounts.has(drive.mount)) continue;
      evaluatedMounts.add(drive.mount);

      await evaluateSingleDiskVolume(machineId, drive.mount, drive.usePercent, th, drive.role || 'unknown');
    }
  } else if (typeof diskUsage === 'number' && !Number.isNaN(diskUsage)) {
    await evaluateSingleDiskVolume(machineId, 'primary', diskUsage, th, 'primary');
  }
};

// ─── Reevaluate latest metric for all registered machines ────────────────────
const reevaluateAllMachines = async () => {
  const machines = await Machine.find().lean();
  const evaluatedMachines = [];
  const errors = [];

  for (const machine of machines) {
    try {
      const latestMetric = await Metric.findOne({ machineId: machine.machineId })
        .sort({ timestamp: -1 })
        .lean();
      if (latestMetric) {
        await evaluateMetricsAlerts(latestMetric);
        evaluatedMachines.push(machine.machineId);
      }
    } catch (err) {
      errors.push({ machineId: machine.machineId, error: err.message });
    }
  }

  return { evaluatedMachines, errors };
};

// ─── Update and persist thresholds to MongoDB, then immediately reevaluate ───
const updateThresholds = async (newThresholds, updatedBy = 'system') => {
  const merged = {
    cpu: { ...alertThresholds.cpu, ...(newThresholds.cpu || {}) },
    ram: { ...alertThresholds.ram, ...(newThresholds.ram || {}) },
    disk: { ...alertThresholds.disk, ...(newThresholds.disk || {}) },
  };

  const validateRange = (val, min, max, name) => {
    if (typeof val !== 'number' || Number.isNaN(val) || val < min || val > max) {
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

  await Settings.findOneAndUpdate(
    { key: 'alertThresholds' },
    { key: 'alertThresholds', value: merged, updatedAt: new Date(), updatedBy },
    { upsert: true, new: true }
  );

  alertThresholds = merged;
  console.log(`[Alert Service] Thresholds updated and persisted to DB by '${updatedBy}'.`);

  // Immediately reevaluate latest metrics for all registered machines
  let reevaluation = { evaluatedMachines: [], errors: [] };
  try {
    reevaluation = await reevaluateAllMachines();
  } catch (err) {
    console.error('[Alert Service] Post-threshold reevaluation error:', err.message);
    reevaluation.errors.push({ machineId: '*', error: err.message });
  }

  return { thresholds: alertThresholds, reevaluation };
};

// Expose reset helper for tests
const _resetCounters = () => {
  consecutiveBreachCounter.cpuCritical = {};
};

module.exports = {
  createAlert,
  autoResolveAlert,
  evaluateMetricsAlerts,
  reevaluateAllMachines,
  getThresholds,
  updateThresholds,
  loadThresholdsFromDB,
  _resetCounters,
};
