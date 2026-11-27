const crypto = require('crypto');
const Machine = require('../models/Machine');
const Alert = require('../models/Alert');
const { broadcastEvent } = require('../sockets/socket');
const { hashApiKey } = require('../middleware/validateAgent');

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
  const { machineId, hostname, operatingSystem, osVersion, ipAddress, agentVersion, systemInfo, agentDiagnostics } = heartbeatData;

  if (!machineId || typeof machineId !== 'string' || !machineId.trim()) {
    const err = new Error('machineId is required');
    err.statusCode = 400;
    throw err;
  }

  const normalizedOs = resolveOperatingSystem(operatingSystem, systemInfo);
  const now = new Date();
  let machine = await Machine.findOne({ machineId });
  let isNewRegistration = false;

  if (!machine) {
    isNewRegistration = true;
    machine = new Machine({
      machineId,
      hostname: hostname || machineId,
      operatingSystem: normalizedOs,
      osVersion: osVersion || systemInfo?.release || '',
      ipAddress: ipAddress || '',
      agentVersion: agentVersion || '1.0.0',
      systemInfo: systemInfo || {},
      agentDiagnostics: agentDiagnostics || {},
      status: 'ONLINE',
      lastHeartbeat: now,
      registeredAt: now,
    });
  } else {
    // Duplicate / conflicting identity guard:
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

    machine.status = 'ONLINE';
    machine.lastHeartbeat = now;
    if (hostname) machine.hostname = hostname;
    if (normalizedOs !== 'Unknown') machine.operatingSystem = normalizedOs;
    if (osVersion || systemInfo?.release) machine.osVersion = osVersion || systemInfo.release;
    if (ipAddress) machine.ipAddress = ipAddress;
    if (agentVersion) machine.agentVersion = agentVersion;
    if (systemInfo && Object.keys(systemInfo).length > 0) {
      machine.systemInfo = { ...(machine.systemInfo?.toObject ? machine.systemInfo.toObject() : machine.systemInfo), ...systemInfo };
    }
    if (agentDiagnostics && typeof agentDiagnostics === 'object') {
      machine.agentDiagnostics = {
        ...(machine.agentDiagnostics?.toObject ? machine.agentDiagnostics.toObject() : machine.agentDiagnostics),
        ...agentDiagnostics,
      };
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

  const statusPayload = {
    machineId: machine.machineId,
    hostname: machine.hostname,
    operatingSystem: machine.operatingSystem,
    osVersion: machine.osVersion,
    ipAddress: machine.ipAddress,
    agentVersion: machine.agentVersion,
    status: machine.status,
    lastHeartbeat: machine.lastHeartbeat,
    registeredAt: machine.registeredAt,
    systemInfo: machine.systemInfo,
    agentDiagnostics: machine.agentDiagnostics,
  };

  if (isNewRegistration) {
    broadcastEvent('machine-registered', statusPayload);
  }
  broadcastEvent('machine-status', statusPayload);

  return machine;
};

// Provision a new machine with a unique machine-bound agent token
const enrollMachine = async ({ machineId, hostname, operatingSystem = 'Unknown', enrolledBy = 'admin' }) => {
  const cleanId = (machineId && machineId.trim())
    ? machineId.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-')
    : `node-${crypto.randomBytes(4).toString('hex')}`;

  const existing = await Machine.findOne({ machineId: cleanId });
  if (existing) {
    const err = new Error(`Machine ID '${cleanId}' is already registered`);
    err.statusCode = 409;
    throw err;
  }

  const rawToken = `syspulse_m_${crypto.randomBytes(24).toString('hex')}`;
  const machine = new Machine({
    machineId: cleanId,
    hostname: (hostname && hostname.trim()) || cleanId,
    operatingSystem: resolveOperatingSystem(operatingSystem),
    status: 'OFFLINE',
    apiKeyHash: hashApiKey(rawToken),
    enrolledBy,
    registeredAt: new Date(),
  });

  await machine.save();

  const publicMachine = machine.toObject();
  delete publicMachine.apiKeyHash;

  broadcastEvent('machine-registered', publicMachine);

  return { machine: publicMachine, agentApiKey: rawToken };
};

// Rotate a machine's bound agent token
const rotateMachineKey = async (machineId) => {
  const machine = await Machine.findOne({ machineId });
  if (!machine) return null;

  const rawToken = `syspulse_m_${crypto.randomBytes(24).toString('hex')}`;
  machine.apiKeyHash = hashApiKey(rawToken);
  await machine.save();
  return { machineId: machine.machineId, agentApiKey: rawToken };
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
  enrollMachine,
  rotateMachineKey,
  decommissionMachine,
  checkMachineStatusTimeouts,
  resolveOperatingSystem,
  OFFLINE_THRESHOLD_MS,
};
