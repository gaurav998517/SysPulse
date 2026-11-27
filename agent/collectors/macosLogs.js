/**
 * macOS Log Collector — Genuine Continuous Streaming
 *
 * Uses `log stream --style ndjson --level info` (macOS Unified Logging) to stream
 * real-time OS events continuously without repeatedly querying historical records.
 * Buffers parsed events into a bounded queue drained by collectMacOSLogs().
 */

const { spawn } = require('child_process');
const os = require('os');
const config = require('../config');
const logger = require('../utils/logger');

const MAX_STREAM_BUFFER = 200;
const streamBuffer = [];
const seenLogKeys = new Set();

let logStreamProc = null;
let lineRemainder = '';
let restartTimer = null;
let isShuttingDown = false;

const macosCollectorStatus = {
  running: false,
  mode: 'stream',
  lastCollectionTime: null,
  lastEventCount: 0,
  lastError: null,
};

/**
 * Map macOS Unified Logging messageType (and explicit source warning indicators)
 * to SysPulse severity without blindly converting default events to WARNING or ERROR.
 */
const mapMacOSLevel = (level, message = '') => {
  const l = (level || 'default').toString().trim().toLowerCase();

  if (l === 'fault') return 'CRITICAL';
  if (l === 'error') return 'ERROR';
  if (l === 'debug') return 'DEBUG';
  if (l === 'warning' || l === 'warn' || l === 'notice') return 'WARNING';

  if ((l === 'default' || l === 'info') && /\b(warning|warn)\b/i.test(message)) {
    return 'WARNING';
  }

  return 'INFO';
};

const parseNdjsonLine = (line) => {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.startsWith('{')) return null;

  try {
    const item = JSON.parse(trimmed);
    const timestamp = item.timestamp || '';
    const subsystem = item.subsystem || item.senderImagePath || '';
    const message = item.eventMessage || item.subsystemMessage || '';
    if (!message) return null;

    const key = `${timestamp}|${subsystem}|${message.substring(0, 60)}`;
    if (seenLogKeys.has(key)) return null;
    seenLogKeys.add(key);
    if (seenLogKeys.size > 3000) seenLogKeys.clear();

    const rawType = item.messageType || item.type || 'default';
    const severity = mapMacOSLevel(rawType, message);
    const provider = item.subsystem || item.senderImagePath || 'macOS';
    const truncatedMsg = message.length > 300 ? message.substring(0, 297) + '...' : message;

    return {
      machineId: config.machineId,
      source: 'macos',
      severity,
      originalSeverity: String(rawType),
      message: `[${provider}] ${truncatedMsg}`,
      eventId: item.processID != null ? String(item.processID) : null,
      metadata: {
        subsystem: item.subsystem || null,
        category: item.category || null,
        processID: item.processID || null,
        messageType: rawType,
      },
      timestamp: timestamp ? new Date(timestamp).toISOString() : new Date().toISOString(),
    };
  } catch (err) {
    return null;
  }
};

const startMacOSLogStream = () => {
  if (os.platform() !== 'darwin' || logStreamProc || isShuttingDown) return;

  try {
    // Stream real-time Unified Log events as NDJSON
    logStreamProc = spawn('log', ['stream', '--style', 'ndjson', '--level', 'info'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    macosCollectorStatus.running = true;
    macosCollectorStatus.lastError = null;
    logger.info('macOS Unified Logging stream started (log stream --style ndjson).');

    logStreamProc.stdout.on('data', (chunk) => {
      const text = lineRemainder + chunk.toString('utf-8');
      const lines = text.split(/\r?\n/);
      lineRemainder = lines.pop() || '';

      for (const line of lines) {
        const entry = parseNdjsonLine(line);
        if (entry) {
          if (streamBuffer.length >= MAX_STREAM_BUFFER) {
            streamBuffer.shift();
          }
          streamBuffer.push(entry);
        }
      }
    });

    logStreamProc.stderr.on('data', (data) => {
      const errText = data.toString('utf-8').trim();
      if (errText) {
        macosCollectorStatus.lastError = errText.slice(0, 200);
      }
    });

    logStreamProc.on('error', (err) => {
      macosCollectorStatus.running = false;
      macosCollectorStatus.lastError = err.message;
      logStreamProc = null;
      logger.warn(`macOS log stream error: ${err.message}`);
    });

    logStreamProc.on('close', (code) => {
      macosCollectorStatus.running = false;
      logStreamProc = null;
      if (!isShuttingDown) {
        if (code !== 0 && !macosCollectorStatus.lastError) {
          macosCollectorStatus.lastError = `log stream exited with code ${code}`;
        }
        // Auto-recover stream after 10s
        if (!restartTimer) {
          restartTimer = setTimeout(() => {
            restartTimer = null;
            startMacOSLogStream();
          }, 10000);
        }
      }
    });
  } catch (err) {
    macosCollectorStatus.running = false;
    macosCollectorStatus.lastError = err.message;
  }
};

const stopMacOSLogStream = () => {
  isShuttingDown = true;
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  if (logStreamProc) {
    logStreamProc.kill('SIGTERM');
    logStreamProc = null;
  }
  macosCollectorStatus.running = false;
};

const collectMacOSLogs = async () => {
  if (os.platform() !== 'darwin') return [];

  if (!logStreamProc && !restartTimer && !isShuttingDown) {
    startMacOSLogStream();
  }

  macosCollectorStatus.lastCollectionTime = new Date().toISOString();
  const drained = streamBuffer.splice(0, 50);
  macosCollectorStatus.lastEventCount = drained.length;
  return drained;
};

module.exports = {
  collectMacOSLogs,
  startMacOSLogStream,
  stopMacOSLogStream,
  mapMacOSLevel,
  parseNdjsonLine,
  getMacOSCollectorStatus: () => ({ ...macosCollectorStatus }),
};
