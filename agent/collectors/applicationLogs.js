const fs = require('fs');
const path = require('path');
const config = require('../config');
const logger = require('../utils/logger');

const MAX_LINES_PER_CYCLE = 100;
const fileStates = new Map(); // filePath -> { position, remainder, missingWarned }

let collectorStatus = {
  lastCollectionTime: null,
  lastError: null,
  watchedFiles: [],
};

const parseSeverity = (line) => {
  const upper = line.toUpperCase();
  if (upper.includes('CRITICAL') || upper.includes('FATAL')) return 'CRITICAL';
  if (upper.includes('ERROR') || upper.includes('FAIL') || upper.includes('EXCEPTION')) return 'ERROR';
  if (upper.includes('WARN')) return 'WARNING';
  return 'INFO';
};

const extractLogTimestamp = (line) => {
  const match = line.match(/^\[([0-9]{4}-[0-9]{2}-[0-9]{2}[T\s][0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?(?:Z|[+-][0-9]{2}:?[0-9]{2})?)\]/);
  if (match) {
    const d = new Date(match[1]);
    if (!isNaN(d.getTime())) {
      return d.toISOString();
    }
  }
  return null;
};

const getConfiguredLogPaths = () => {
  const raw = process.env.APP_LOG_PATHS || config.appLogPath || './sample-app.log';
  return raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (path.isAbsolute(p) ? p : path.resolve(__dirname, '..', p)));
};

const readFileIncremental = (filePath) => {
  const collectedLogs = [];
  let state = fileStates.get(filePath);
  if (!state) {
    state = { position: 0, remainder: '', missingWarned: false };
    fileStates.set(filePath, state);
  }

  if (!fs.existsSync(filePath)) {
    // Initialize default sample-app.log only if it is the configured default path
    if (filePath.endsWith('sample-app.log')) {
      try {
        fs.writeFileSync(
          filePath,
          `[${new Date().toISOString()}] INFO: SysPulse application log watcher initialized.\n`
        );
        state.position = 0;
        state.missingWarned = false;
      } catch (err) {
        if (!state.missingWarned) {
          logger.warn(`Cannot create application log file (${filePath}): ${err.message}`);
          state.missingWarned = true;
        }
        return [];
      }
    } else {
      if (!state.missingWarned) {
        logger.debug(`Configured log file not found (skipping gracefully): ${filePath}`);
        state.missingWarned = true;
      }
      return [];
    }
  }

  state.missingWarned = false;

  try {
    const stats = fs.statSync(filePath);

    // Handle file truncation / log rotation
    if (stats.size < state.position) {
      logger.info(`Log rotation/truncation detected on ${path.basename(filePath)}. Resetting pointer.`);
      state.position = 0;
      state.remainder = '';
    }

    if (stats.size === state.position) {
      return [];
    }

    // Cap single read to 256 KB to prevent unbounded memory consumption
    const maxChunk = 256 * 1024;
    const bytesToRead = Math.min(stats.size - state.position, maxChunk);
    const buffer = Buffer.alloc(bytesToRead);

    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, buffer, 0, bytesToRead, state.position);
    fs.closeSync(fd);

    state.position += bytesToRead;

    const rawChunk = state.remainder + buffer.toString('utf-8');
    const lines = rawChunk.split(/\r?\n/);
    state.remainder = lines.pop() || '';

    const now = new Date();
    const boundedLines = lines.slice(0, MAX_LINES_PER_CYCLE);

    for (const rawLine of boundedLines) {
      const line = rawLine.trim();
      if (!line) continue;

      const severity = parseSeverity(line);
      const lineTimestamp = extractLogTimestamp(line) || now.toISOString();
      collectedLogs.push({
        machineId: config.machineId,
        source: 'application',
        severity,
        message: line,
        eventId: null,
        metadata: {
          file: path.basename(filePath),
          parsedAt: now.toISOString(),
        },
        timestamp: lineTimestamp,
      });
    }
  } catch (error) {
    collectorStatus.lastError = error.message;
    logger.warn(`Error reading application log file (${filePath}): ${error.message}`);
  }

  return collectedLogs;
};

const collectNewApplicationLogs = () => {
  const paths = getConfiguredLogPaths();
  collectorStatus.watchedFiles = paths.map((p) => path.basename(p));
  collectorStatus.lastCollectionTime = new Date().toISOString();
  collectorStatus.lastError = null;

  const allLogs = [];
  for (const filePath of paths) {
    const entries = readFileIncremental(filePath);
    allLogs.push(...entries);
  }
  return allLogs;
};

const appendSampleLog = (message, severity = 'INFO') => {
  const filePath = path.resolve(__dirname, '..', config.appLogPath);
  const entry = `[${new Date().toISOString()}] ${severity.toUpperCase()}: ${message}\n`;
  fs.appendFileSync(filePath, entry);
};

module.exports = {
  collectNewApplicationLogs,
  appendSampleLog,
  getAppLogCollectorStatus: () => ({ ...collectorStatus }),
};
