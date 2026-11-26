const http = require('http');
const https = require('https');
const { URL } = require('url');
const config = require('../config');
const logger = require('../utils/logger');

// Bounded local log queue
const MAX_QUEUE_SIZE = 500;
const logQueue = [];

// Backoff state
let backoffDelay = 1000;
const MAX_BACKOFF_DELAY = 30000;
let isBackendAvailable = true;

const postJson = (endpointPath, payload) => {
  return new Promise((resolve, reject) => {
    try {
      const fullUrl = new URL(endpointPath, config.backendUrl);
      const isHttps = fullUrl.protocol === 'https:';
      const client = isHttps ? https : http;

      const bodyData = JSON.stringify(payload);

      const options = {
        hostname: fullUrl.hostname,
        port: fullUrl.port || (isHttps ? 443 : 80),
        path: fullUrl.pathname + fullUrl.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyData),
          'x-agent-key': config.agentApiKey,
        },
        timeout: 4000,
      };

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
        reject(new Error('Request timed out'));
      });

      req.write(bodyData);
      req.end();
    } catch (err) {
      reject(err);
    }
  });
};

const sendMetrics = async (metricsPayload) => {
  try {
    await postJson('/api/metrics', metricsPayload);
    if (!isBackendAvailable) {
      logger.info('Backend connection re-established! Metrics delivery resumed.');
      isBackendAvailable = true;
      backoffDelay = 1000;
    }
    return true;
  } catch (error) {
    if (isBackendAvailable) {
      logger.warn(`Backend unavailable: ${error.message}. Switching to exponential backoff.`);
      isBackendAvailable = false;
    }
    backoffDelay = Math.min(backoffDelay * 2, MAX_BACKOFF_DELAY);
    return false;
  }
};

const enqueueLogs = (logs = []) => {
  if (!logs || logs.length === 0) return;

  for (const log of logs) {
    if (logQueue.length >= MAX_QUEUE_SIZE) {
      // Drop oldest to keep queue strictly bounded
      logQueue.shift();
    }
    logQueue.push(log);
  }
};

const flushLogQueue = async () => {
  if (logQueue.length === 0 || !isBackendAvailable) return;

  const batch = logQueue.splice(0, 50); // Send in batches of up to 50
  try {
    await postJson('/api/logs/batch', { logs: batch });
  } catch (err) {
    logger.warn(`Failed to flush log batch (${batch.length} logs): ${err.message}. Re-queueing.`);
    // Put back at beginning of queue
    logQueue.unshift(...batch);
    if (logQueue.length > MAX_QUEUE_SIZE) {
      logQueue.splice(MAX_QUEUE_SIZE);
    }
  }
};

module.exports = {
  postJson,
  sendMetrics,
  enqueueLogs,
  flushLogQueue,
  getQueueSize: () => logQueue.length,
  isBackendHealthy: () => isBackendAvailable,
};
