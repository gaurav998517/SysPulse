const Machine = require('../models/Machine');
const { broadcastEvent } = require('../sockets/socket');

const OFFLINE_THRESHOLD_MS = 45 * 1000; // 45 seconds

// Handle heartbeat sent by the agent
const processHeartbeat = async (heartbeatData) => {
  const { machineId, hostname, operatingSystem, systemInfo } = heartbeatData;

  const now = new Date();
  let machine = await Machine.findOne({ machineId });

  if (!machine) {
    machine = new Machine({
      machineId,
      hostname: hostname || 'Windows-Host',
      operatingSystem: operatingSystem || 'Windows',
      systemInfo: systemInfo || {},
      status: 'ONLINE',
      lastHeartbeat: now,
      registeredAt: now,
    });
  } else {
    machine.status = 'ONLINE';
    machine.lastHeartbeat = now;
    if (systemInfo) machine.systemInfo = systemInfo;
    if (hostname) machine.hostname = hostname;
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
    status: machine.status,
    lastHeartbeat: machine.lastHeartbeat,
    systemInfo: machine.systemInfo,
  });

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
        status: 'OFFLINE',
        lastHeartbeat: machine.lastHeartbeat,
      });

      // Lazy import to avoid circular dependency
      const { createAlert } = require('./alert.service');
      await createAlert({
        machineId: machine.machineId,
        type: 'AGENT_OFFLINE',
        severity: 'CRITICAL',
        message: `Agent heartbeat timeout: Host ${machine.hostname} has gone OFFLINE.`,
      });
    }
  } catch (error) {
    console.error('[Agent Service Error] Timeout check error:', error.message);
  }
};

module.exports = {
  processHeartbeat,
  checkMachineStatusTimeouts,
  OFFLINE_THRESHOLD_MS,
};
