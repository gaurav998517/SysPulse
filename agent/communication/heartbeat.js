const config = require('../config');
const { postJson } = require('./sender');
const { getStaticSystemInfo } = require('../utils/systemInfo');
const logger = require('../utils/logger');

let heartbeatTimer = null;

const sendHeartbeat = async () => {
  try {
    const staticInfo = await getStaticSystemInfo();
    const payload = {
      machineId: config.machineId,
      hostname: staticInfo.hostname || config.hostname,
      // Canonical OS label derived from os.platform() ('Windows' | 'macOS' | 'Linux')
      operatingSystem: staticInfo.platformName || 'Unknown',
      systemInfo: {
        cpuModel: staticInfo.cpuModel,
        cores: staticInfo.cores,
        totalMemory: staticInfo.totalMemory,
        platform: staticInfo.platform,
        arch: staticInfo.arch,
        release: staticInfo.release,
        distro: staticInfo.distro,
      },
    };

    await postJson('/api/agent/heartbeat', payload);
    logger.debug(`Heartbeat dispatched for ${config.machineId} (${payload.operatingSystem})`);
  } catch (error) {
    logger.debug(`Heartbeat skipped or backend unreachable: ${error.message}`);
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
