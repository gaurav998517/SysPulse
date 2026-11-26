const Machine = require('../models/Machine');
const Alert = require('../models/Alert');
const { broadcastEvent } = require('../sockets/socket');

const OFFLINE_THRESHOLD_MS = 45 * 1000; // 45 seconds

/**
 * Derive canonical OS label from systemInfo.platform or reported operatingSystem.
 * Never infers OS from machineId and never defaults to 'Windows'.
 */
const resolveOperatingSystem = (operatingSystem, systemInfo = {}) => {
  const platform = (systemInfo?.platform || '').toLowerCase();
  if (platform === 'darwin') return 'macOS';
  if (platform === 'win32') return 'Windows';
  if (platform === 'linux') return 'Linux';

  if (typeof operatingSystem === 'string' && operatingSystem.trim()) {
    const lower = operatingSystem.trim().toLowerCase();
    if (lower.includes('darwin') || lower.includes('mac')) return 'macOS';
    if (lower.includes('win')) return 'Windows';
    if (lower.includes('linux') || lower.includes('ubuntu') || lower.includes('debian')) return 'Linux';
    return operatingSystem.trim();
  }

  return 'Unknown';
};

// Handle heartbeat sent by the agent
const processHeartbeat = async (heartbeatData) => {
  const { machineId, hostname, operatingSystem, systemInfo } = heartbeatData;

  if (!machineId || typeof machineId !== 'string' || !machineId.trim()) {
    const err = new Error('machineId is required');
    err.statusCode = 400;
    throw err;
  }

  const normalizedOs = resolveOperatingSystem(operatingSystem, systemInfo);
  const now = new Date();
  let machine = await Machine.findOne({ machineId });

  if (!machine) {
    machine = new Machine({
      machineId,
      hostname: hostname || machineId,
      operatingSystem: normalizedOs,
      systemInfo: systemInfo || {},
      status: 'ONLINE',
      lastHeartbeat: now,
      registeredAt: now,
    });
  } else {
    // Duplicate / conflicting identity guard:
    // Reject if a different physical host (different hostname AND different platform,
    // or another actively ONLINE host with a different hostname) tries to claim this machineId.
    const existingPlatform = machine.systemInfo?.platform;
    const incomingPlatform = systemInfo?.platform;
    const hostnameChanged = hostname && machine.hostname && machine.hostname !== hostname;
    const platformChanged = existingPlatform && incomingPlatform && existingPlatform !== incomingPlatform;

    if (hostnameChanged && (platformChanged || machine.status === 'ONLINE')) {
      const err = new Error(
        `Conflicting machine identity: machineId '${machineId}' is already registered to host '${machine.hostname}' (${machine.operatingSystem}). Use a unique MACHINE_ID for '${hostname}'.`
      );
      err.statusCode = 409;
      throw err;
    }

    // Update status, hostname, operatingSystem, and systemInfo on every valid heartbeat
    machine.status = 'ONLINE';
    machine.lastHeartbeat = now;
    if (hostname) machine.hostname = hostname;
    if (normalizedOs !== 'Unknown') machine.operatingSystem = normalizedOs;
    if (systemInfo && Object.keys(systemInfo).length > 0) {
      machine.systemInfo = { ...(machine.systemInfo?.toObject ? machine.systemInfo.toObject() : machine.systemInfo), ...systemInfo };
    }
  }

  await machine.save();

  // Auto-resolve any active AGENT_OFFLINE alert
  try {
    const { autoResolveAlert } = require('./alert.service');
    await autoResolveAlert(machine.machineId, 'AGENT_OFFLINE', 'Heartbeat received');
  } catch (e) {
    // Suppress if alert service not ready
  }

  // Broadcast real-time status update
  broadcastEvent('machine-status', {
    machineId: machine.machineId,
    hostname: machine.hostname,
    operatingSystem: machine.operatingSystem,
    status: machine.status,
    lastHeartbeat: machine.lastHeartbeat,
    systemInfo: machine.systemInfo,
  });

  return machine;
};

// Admin-only decommissioning of an obsolete machine registration
const decommissionMachine = async (machineId, removedBy = 'admin') => {
  const machine = await Machine.findOneAndDelete({ machineId });
  if (!machine) {
    return null;
  }

  // Resolve any lingering active alerts for the decommissioned machine
  await Alert.updateMany(
    { machineId, status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] } },
    {
      $set: {
        status: 'RESOLVED',
        resolvedAt: new Date(),
        resolvedBy: removedBy,
      },
    }
  );

  broadcastEvent('machine-removed', { machineId });
  console.log(`[Agent Service] Machine '${machineId}' decommissioned by '${removedBy}'.`);
  return machine;
};

// Check for machines that have exceeded the 45s offline threshold
const checkMachineStatusTimeouts = async () => {
  try {
    const cutoff = new Date(Date.now() - OFFLINE_THRESHOLD_MS);
    const machines = await Machine.find({
      status: 'ONLINE',
      lastHeartbeat: { $lt: cutoff },
    });

    for (const machine of machines) {
      machine.status = 'OFFLINE';
      await machine.save();

      console.warn(`[Agent Service] Machine ${machine.machineId} marked OFFLINE (no heartbeat for >45s)`);

      broadcastEvent('machine-status', {
        machineId: machine.machineId,
        hostname: machine.hostname,
        operatingSystem: machine.operatingSystem,
        status: 'OFFLINE',
        lastHeartbeat: machine.lastHeartbeat,
        systemInfo: machine.systemInfo,
      });

      const { createAlert } = require('./alert.service');
      await createAlert({
        machineId: machine.machineId,
        type: 'AGENT_OFFLINE',
        severity: 'CRITICAL',
        message: `Agent heartbeat timeout: Host ${machine.hostname} has gone OFFLINE.`,
        metadata: { machineId: machine.machineId, metricType: 'AGENT_STATUS' },
      });
    }
  } catch (error) {
    console.error('[Agent Service Error] Timeout check error:', error.message);
  }
};

module.exports = {
  processHeartbeat,
  decommissionMachine,
  checkMachineStatusTimeouts,
  resolveOperatingSystem,
  OFFLINE_THRESHOLD_MS,
};
