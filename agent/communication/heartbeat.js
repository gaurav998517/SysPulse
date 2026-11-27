const os = require('os');
const config = require('../config');
const { postJson, getSenderDiagnostics } = require('./sender');
const { getStaticSystemInfo } = require('../utils/systemInfo');
const { getAppLogCollectorStatus } = require('../collectors/applicationLogs');
const { getMacOSCollectorStatus } = require('../collectors/macosLogs');
const { getWindowsCollectorStatus } = require('../collectors/windowsEvents');
const logger = require('../utils/logger');

let heartbeatTimer = null;

const getPrimaryIpAddress = () => {
  const interfaces = os.networkInterfaces();
  for (const list of Object.values(interfaces)) {
    for (const iface of list || []) {
      if (iface && !iface.internal && iface.family === 'IPv4') {
        return iface.address;
      }
    }
  }
  return '';
};

const sendHeartbeat = async () => {
  try {
    const staticInfo = await getStaticSystemInfo();
    const senderDiag = getSenderDiagnostics();
    const osCollector = os.platform() === 'darwin'
      ? getMacOSCollectorStatus()
      : os.platform() === 'win32'
        ? getWindowsCollectorStatus()
        : getAppLogCollectorStatus();

    const payload = {
      machineId: config.machineId,
      hostname: staticInfo.hostname || config.hostname,
      // Canonical OS label derived from os.platform() ('Windows' | 'macOS' | 'Linux')
      operatingSystem: staticInfo.platformName || 'Unknown',
      osVersion: staticInfo.release || os.release(),
      ipAddress: getPrimaryIpAddress(),
      agentVersion: '1.0.0',
      systemInfo: {
        cpuModel: staticInfo.cpuModel,
        cores: staticInfo.cores,
        totalMemory: staticInfo.totalMemory,
        platform: staticInfo.platform,
        arch: staticInfo.arch,
        release: staticInfo.release,
        distro: staticInfo.distro,
      },
      agentDiagnostics: {
        collectorRunning: Boolean(osCollector.running),
        lastCollectionTime: osCollector.lastCollectionTime || null,
        collectorError: osCollector.lastError || null,
        lastSuccessfulUpload: senderDiag.lastSuccessfulDelivery || null,
        lastUploadError: senderDiag.lastDeliveryError || null,
        queueSize: senderDiag.queuedCount ?? 0,
        failedUploads: senderDiag.failedUploads ?? 0,
      },
    };

    await postJson('/api/agent/heartbeat', payload);
    logger.debug(`Heartbeat dispatched for ${config.machineId} (${payload.operatingSystem})`);
    return true;
  } catch (error) {
    logger.debug(`Heartbeat skipped or backend unreachable: ${error.message}`);
    return false;
  }
};

const startHeartbeat = () => {
  // Send first heartbeat immediately
  sendHeartbeat();

  heartbeatTimer = setInterval(() => {
    sendHeartbeat();
  }, config.heartbeatIntervalMs);

  logger.info(`Heartbeat service started (every ${config.heartbeatIntervalMs / 1000}s)`);
};

const stopHeartbeat = () => {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
};

module.exports = {
  sendHeartbeat,
  startHeartbeat,
  stopHeartbeat,
};
