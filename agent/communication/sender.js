const http = require('http');
const https = require('https');
const { URL } = require('url');
const config = require('../config');
const logger = require('../utils/logger');

// Bounded local log queue
const MAX_QUEUE_SIZE = 500;
const BATCH_SIZE = 50;
const logQueue = [];

// Backoff state
let backoffDelay = 1000;
const MAX_BACKOFF_DELAY = 30000;
let isBackendAvailable = true;

// Diagnostic telemetry (never stores credentials)
const diagnostics = {
  collectedCount: 0,
  queuedCount: 0,
  sentCount: 0,
  acceptedCount: 0,
  rejectedCount: 0,
  droppedCount: 0,
  failedUploads: 0,
  lastSuccessfulDelivery: null,
  lastDeliveryError: null,
};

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
          'x-machine-id': config.machineId,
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
            reject(new Error(`HTTP ${res.statusCode}: ${respData.slice(0, 200)}`));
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
  if (!Array.isArray(logs) || logs.length === 0) return;

  diagnostics.collectedCount += logs.length;

  for (const log of logs) {
    if (logQueue.length >= MAX_QUEUE_SIZE) {
      logQueue.shift();
      diagnostics.droppedCount += 1;
      logger.warn(`Log queue overflow (max ${MAX_QUEUE_SIZE}): dropped oldest entry (total dropped: ${diagnostics.droppedCount}).`);
    }
    logQueue.push(log);
  }
  diagnostics.queuedCount = logQueue.length;
};

const flushLogQueue = async () => {
  if (logQueue.length === 0) return { sent: 0, accepted: 0, rejected: 0 };

  const batch = logQueue.splice(0, BATCH_SIZE);
  diagnostics.sentCount += batch.length;

  try {
    const res = await postJson('/api/logs/batch', { logs: batch });
    if (!isBackendAvailable) {
      logger.info('Backend connection re-established via log delivery!');
      isBackendAvailable = true;
      backoffDelay = 1000;
    }

    const accepted = res?.data?.ingested ?? batch.length;
    const rejected = res?.data?.rejected ?? 0;
    diagnostics.acceptedCount += accepted;
    diagnostics.rejectedCount += rejected;
    diagnostics.queuedCount = logQueue.length;
    diagnostics.lastSuccessfulDelivery = new Date().toISOString();
    diagnostics.lastDeliveryError = null;

    logger.debug(
      `Log batch delivered: sent=${batch.length}, accepted=${accepted}, rejected=${rejected}, queued=${logQueue.length}`
    );

    return { sent: batch.length, accepted, rejected };
  } catch (err) {
    diagnostics.failedUploads += 1;
    diagnostics.lastDeliveryError = err.message;
    logger.warn(`Failed to flush log batch (${batch.length} logs): ${err.message}. Re-queueing.`);
    // Put back at beginning of queue while respecting MAX_QUEUE_SIZE
    logQueue.unshift(...batch);
    if (logQueue.length > MAX_QUEUE_SIZE) {
      const overflow = logQueue.length - MAX_QUEUE_SIZE;
      logQueue.splice(MAX_QUEUE_SIZE);
      diagnostics.droppedCount += overflow;
    }
    diagnostics.queuedCount = logQueue.length;
    return { sent: 0, accepted: 0, rejected: 0, error: err.message };
  }
};

module.exports = {
  postJson,
  sendMetrics,
  enqueueLogs,
  flushLogQueue,
  getQueueSize: () => logQueue.length,
  isBackendHealthy: () => isBackendAvailable,
  getSenderDiagnostics: () => ({ ...diagnostics, queuedCount: logQueue.length }),
};
