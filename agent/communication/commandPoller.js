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
let isPolling = false; // Guard against overlapping async poll cycles

// ─── Generic HTTP request helper ─────────────────────────────────────────────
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
        timeout: 5000,
      };

      if (bodyData) {
        options.headers['Content-Length'] = Buffer.byteLength(bodyData);
      }

      const req = client.request(options, (res) => {
        let respData = '';
        res.on('data', (chunk) => (respData += chunk));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try { resolve(JSON.parse(respData)); } catch (e) { resolve({ success: true }); }
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${respData}`));
          }
        });
      });

      req.on('error', (err) => reject(err));
      req.on('timeout', () => { req.destroy(); reject(new Error('Request timeout')); });

      if (bodyData) req.write(bodyData);
      req.end();
    } catch (err) {
      reject(err);
    }
  });
};

// ─── Execute a single allowlisted command ─────────────────────────────────────
const executeCommand = async (command) => {
  const { _id, commandType, params, machineId } = command;

  // Verify this command belongs to our machine (agent-side ownership check)
  if (machineId !== config.machineId) {
    logger.warn(`Refusing command ${_id} — machineId mismatch (expected: ${config.machineId}, got: ${machineId})`);
    return;
  }

  logger.info(`Executing allowlisted command: ${commandType} (ID: ${_id})`);

  // ── Mark command as RUNNING (PENDING → RUNNING) before starting execution ──
  try {
    await requestApi(`/api/agent/commands/${_id}/result`, 'PATCH', {
      status: 'RUNNING',
      result: null,
    });
  } catch (err) {
    logger.warn(`Could not mark command ${_id} as RUNNING: ${err.message}`);
    // Continue anyway — better to execute and report than to silently abandon
  }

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
          platform: config.platform,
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
          platform: config.platform,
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
        // Validate and cap duration to prevent resource abuse
        const rawDuration = params?.duration;
        const duration = (typeof rawDuration === 'number' && rawDuration > 0)
          ? Math.min(rawDuration, 60) // hard cap: 60s max
          : 15;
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
    logger.error(`Command execution failed: ${commandType} — ${error.message}`);
  }

  // ── Report final result back to backend (RUNNING → COMPLETED/FAILED) ──
  try {
    await requestApi(`/api/agent/commands/${_id}/result`, 'PATCH', { status, result });
    logger.info(`Command ${_id} (${commandType}) completed with status: ${status}`);
  } catch (err) {
    logger.warn(`Failed to update command ${_id} result on backend: ${err.message}`);
  }
};

// ─── Poll for pending commands — with overlap guard ───────────────────────────
const pollPendingCommands = async () => {
  if (isPolling) return; // Prevent concurrent poll cycles
  isPolling = true;

  try {
    const response = await requestApi(
      `/api/agent/commands/pending?machineId=${encodeURIComponent(config.machineId)}`
    );

    if (response && response.success && Array.isArray(response.data)) {
      for (const cmd of response.data) {
        // Execute commands sequentially to avoid resource contention
        await executeCommand(cmd);
      }
    }
  } catch (err) {
    // Backend offline or unreachable — suppress, will retry on next cycle
  } finally {
    isPolling = false;
  }
};

// ─── Use recursive setTimeout to avoid overlapping intervals ─────────────────
const scheduleNextPoll = () => {
  pollTimer = setTimeout(async () => {
    await pollPendingCommands();
    scheduleNextPoll(); // Schedule next poll only after current one finishes
  }, config.commandPollIntervalMs);
};

const startCommandPoller = () => {
  scheduleNextPoll();
  logger.info(`Command poller started (polling every ${config.commandPollIntervalMs / 1000}s)`);
};

const stopCommandPoller = () => {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
};

module.exports = {
  startCommandPoller,
  stopCommandPoller,
  pollPendingCommands,
  executeCommand,
};
