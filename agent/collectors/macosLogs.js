/**
 * macOS Log Collector
 *
 * Collects recent system log entries using the macOS Unified Logging (`log show`).
 * Uses valid NSPredicate syntax (`messageType == error OR messageType == fault`)
 * and generous maxBuffer so `log show` does not fail silently.
 */

const { execFile } = require('child_process');
const os = require('os');
const config = require('../config');
const logger = require('../utils/logger');

const seenLogKeys = new Set();

let macosCollectorStatus = {
  lastCollectionTime: null,
  lastEventCount: 0,
  lastError: null,
};

const mapMacOSLevel = (level) => {
  if (!level) return 'INFO';
  const l = String(level).toLowerCase();
  if (l === 'fault' || l === 'critical') return 'CRITICAL';
  if (l === 'error') return 'ERROR';
  if (l.includes('warn') || l === 'notice') return 'WARNING';
  return 'INFO';
};

const queryMacOSLog = (predicateFilter = 'messageType == error OR messageType == fault', maxEvents = 15) => {
  return new Promise((resolve) => {
    if (os.platform() !== 'darwin') {
      return resolve([]);
    }

    const args = [
      'show',
      '--last', '1m',
      '--style', 'json',
      '--info',
    ];

    if (predicateFilter) {
      args.push('--predicate', predicateFilter);
    }

    execFile('log', args, { timeout: 8000, maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        macosCollectorStatus.lastError = (stderr || error.message || '').trim().slice(0, 200);
        if (error.code === 'ENOENT') {
          logger.debug('macOS `log` command not found — skipping system log collection.');
        } else {
          logger.debug(`macOS log query returned non-zero: ${macosCollectorStatus.lastError}`);
        }
        return resolve([]);
      }

      try {
        macosCollectorStatus.lastError = null;
        const raw = stdout.trim();
        if (!raw || raw === '[]') return resolve([]);

        const parsed = JSON.parse(raw);
        const items = Array.isArray(parsed) ? parsed : [];
        resolve(items.slice(-maxEvents));
      } catch (parseErr) {
        macosCollectorStatus.lastError = `JSON parse error: ${parseErr.message}`;
        resolve([]);
      }
    });
  });
};

const collectMacOSLogs = async () => {
  const events = [];
  if (os.platform() !== 'darwin') return events;

  macosCollectorStatus.lastCollectionTime = new Date().toISOString();

  try {
    const rawItems = await queryMacOSLog('messageType == error OR messageType == fault', 15);

    for (const item of rawItems) {
      if (!item) continue;

      const timestamp = item.timestamp || '';
      const subsystem = item.subsystem || item.senderImagePath || '';
      const message = item.eventMessage || item.subsystemMessage || '';
      const key = `${timestamp}|${subsystem}|${message.substring(0, 60)}`;

      if (seenLogKeys.has(key)) continue;
      seenLogKeys.add(key);

      if (seenLogKeys.size > 2000) {
        seenLogKeys.clear();
      }

      const severity = mapMacOSLevel(item.messageType || item.type);
      const provider = item.subsystem || item.senderImagePath || 'macOS';
      const truncatedMsg = message.length > 300
        ? message.substring(0, 297) + '...'
        : message;

      events.push({
        machineId: config.machineId,
        source: 'macos',
        severity,
        message: `[${provider}] ${truncatedMsg || 'System event recorded'}`,
        eventId: null,
        metadata: {
          subsystem: item.subsystem || null,
          category: item.category || null,
          processID: item.processID || null,
          messageType: item.messageType || null,
        },
        timestamp: timestamp ? new Date(timestamp).toISOString() : new Date().toISOString(),
      });
    }

    macosCollectorStatus.lastEventCount = events.length;
  } catch (err) {
    macosCollectorStatus.lastError = err.message;
    logger.debug(`macOS log collection error (non-critical): ${err.message}`);
  }

  return events;
};

module.exports = {
  collectMacOSLogs,
  mapMacOSLevel,
  getMacOSCollectorStatus: () => ({ ...macosCollectorStatus }),
};
