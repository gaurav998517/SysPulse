const http = require('http');
const https = require('https');
const { URL } = require('url');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const logger = require('../utils/logger');
const { getStaticSystemInfo } = require('../utils/systemInfo');
const { startCpuStress, stopCpuStress, getCpuStressStatus } = require('../utils/cpuStress');
const { collectSystemMetrics } = require('../collectors/metrics');
const { getQueueSize } = require('./sender');

let pollTimer = null;

const requestApi = (endpointPath, method = 'GET', payload = null) => {
  return new Promise((resolve, reject) => {
    try {
      const fullUrl = new URL(endpointPath, config.backendUrl);
      const isHttps = fullUrl.protocol === 'https:';
      const client = isHttps ? https : http;

      const bodyData = payload ? JSON.stringify(payload) : null;

      const options = {
        hostname: fullUrl.hostname,
        port: fullUrl.port || (isHttps ? 443 : 80),
        path: fullUrl.pathname + fullUrl.search,
        method,
        headers: {
          'Content-Type': 'application/json',
          'x-agent-key': config.agentApiKey,
        },
        timeout: 4000,
      };

      if (bodyData) {
        options.headers['Content-Length'] = Buffer.byteLength(bodyData);
      }

      const req = client.request(options, (res) => {
        let respData = '';
        res.on('data', (chunk) => (respData += chunk));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(respData));
            } catch (e) {
              resolve({ success: true });
            }
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${respData}`));
          }
        });
      });

      req.on('error', (err) => reject(err));
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timeout'));
      });

      if (bodyData) {
        req.write(bodyData);
      }
      req.end();
    } catch (err) {
      reject(err);
    }
  });
};

const executeCommand = async (command) => {
  const { _id, commandType, params } = command;
  logger.info(`Executing allowlisted command: ${commandType} (ID: ${_id})`);

  let result = null;
  let status = 'COMPLETED';

  try {
    switch (commandType) {
      case 'HEALTH_REPORT': {
        const metrics = await collectSystemMetrics();
        const sys = await getStaticSystemInfo();
        result = {
          hostname: config.hostname,
          machineId: config.machineId,
          cpuUsage: metrics.cpuUsage,
          ramUsage: metrics.ramUsage,
          diskDrives: metrics.diskDrives,
          uptime: metrics.uptime,
          system: sys,
          generatedAt: new Date().toISOString(),
        };
        break;
      }

      case 'AGENT_STATUS': {
        const stressStatus = getCpuStressStatus();
        result = {
          agentVersion: '1.0.0',
          machineId: config.machineId,
          hostname: config.hostname,
          uptimeSec: process.uptime(),
          nodeVersion: process.version,
          pendingLogQueue: getQueueSize(),
          cpuStressActive: stressStatus.isRunning,
          activeWorkers: stressStatus.activeWorkers,
          currentTime: new Date().toISOString(),
        };
        break;
      }

      case 'CPU_TEST_START': {
        const duration = params?.duration || 15;
        result = startCpuStress(duration);
        break;
      }

      case 'CPU_TEST_STOP': {
        result = stopCpuStress('Requested by administrator');
        break;
      }

      case 'LOG_DIAGNOSTICS': {
        const logPath = path.resolve(__dirname, '..', config.appLogPath);
        const exists = fs.existsSync(logPath);
        let sizeBytes = 0;
        let snippet = '';

        if (exists) {
          const stat = fs.statSync(logPath);
          sizeBytes = stat.size;
          const content = fs.readFileSync(logPath, 'utf-8');
          const lines = content.split('\n').filter(Boolean);
          snippet = lines.slice(-5).join('\n');
        }

        result = {
          appLogPath: config.appLogPath,
          absolutePath: logPath,
          fileExists: exists,
          fileSizeBytes: sizeBytes,
          last5Lines: snippet,
          checkedAt: new Date().toISOString(),
        };
        break;
      }

      default:
        status = 'FAILED';
        result = { error: `Unrecognized command type: ${commandType}` };
    }
  } catch (error) {
    status = 'FAILED';
    result = { error: error.message };
    logger.error(`Command execution failed: ${error.message}`);
  }

  // Report result back to backend
  try {
    await requestApi(`/api/agent/commands/${_id}/result`, 'PATCH', {
      status,
      result,
    });
    logger.info(`Command ${_id} status updated to ${status}`);
  } catch (err) {
    logger.warn(`Failed to update command ${_id} result on backend: ${err.message}`);
  }
};

const pollPendingCommands = async () => {
  try {
    const response = await requestApi(`/api/agent/commands/pending?machineId=${config.machineId}`);
    if (response && response.success && Array.isArray(response.data)) {
      for (const cmd of response.data) {
        await executeCommand(cmd);
      }
    }
  } catch (err) {
    // Backend offline or no pending commands
  }
};

const startCommandPoller = () => {
  pollTimer = setInterval(() => {
    pollPendingCommands();
  }, config.commandPollIntervalMs);

  logger.info(`Command poller started (polling every ${config.commandPollIntervalMs / 1000}s)`);
};

const stopCommandPoller = () => {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
};

module.exports = {
  startCommandPoller,
  stopCommandPoller,
  pollPendingCommands,
  executeCommand,
};
