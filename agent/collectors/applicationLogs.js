const fs = require('fs');
const path = require('path');
const config = require('../config');
const logger = require('../utils/logger');

let previousPosition = 0;
let remainderBuffer = '';

const parseSeverity = (line) => {
  const upper = line.toUpperCase();
  if (upper.includes('CRITICAL')) return 'CRITICAL';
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

const collectNewApplicationLogs = () => {
  const filePath = path.resolve(__dirname, '..', config.appLogPath);
  const collectedLogs = [];

  if (!fs.existsSync(filePath)) {
    // If test log file does not exist, create it with initial banner
    try {
      fs.writeFileSync(filePath, `[${new Date().toISOString()}] INFO: SysPulse sample application log initialized.\n`);
      previousPosition = 0;
    } catch (err) {
      logger.warn(`Cannot create sample log file: ${err.message}`);
      return [];
    }
  }

  try {
    const stats = fs.statSync(filePath);

    // Handle file truncation / rotation
    if (stats.size < previousPosition) {
      logger.info('Log file truncation or rotation detected. Resetting file pointer.');
      previousPosition = 0;
      remainderBuffer = '';
    }

    if (stats.size === previousPosition) {
      return []; // No new bytes
    }

    const bytesToRead = stats.size - previousPosition;
    const buffer = Buffer.alloc(bytesToRead);

    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, buffer, 0, bytesToRead, previousPosition);
    fs.closeSync(fd);

    previousPosition = stats.size;

    const rawChunk = remainderBuffer + buffer.toString('utf-8');
    const lines = rawChunk.split(/\r?\n/);

    // If the chunk doesn't end in newline, the last segment is incomplete
    remainderBuffer = lines.pop();

    const now = new Date();

    for (const rawLine of lines) {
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
    logger.warn(`Error reading application log file (${filePath}): ${error.message}`);
  }

  return collectedLogs;
};

// Helper to simulate/append test log lines into sample-app.log
const appendSampleLog = (message, severity = 'INFO') => {
  const filePath = path.resolve(__dirname, '..', config.appLogPath);
  const entry = `[${new Date().toISOString()}] ${severity.toUpperCase()}: ${message}\n`;
  fs.appendFileSync(filePath, entry);
};

module.exports = {
  collectNewApplicationLogs,
  appendSampleLog,
};
