/**
 * macOS Log Collector
 *
 * Collects recent system log entries using the macOS `log` command.
 * This is the native macOS equivalent of Windows Event Log collection.
 *
 * Requirements:
 *   - macOS 10.12 Sierra or later
 *   - The process user must have read access to the system log store
 *
 * Usage: runs only on macOS (os.platform() === 'darwin')
 */

const { execFile } = require('child_process');
const os = require('os');
const config = require('../config');
const logger = require('../utils/logger');

// Cache seen log signatures to prevent duplicate collection across polling cycles
const seenLogKeys = new Set();

// Map macOS log level strings to SysPulse severity levels
const mapMacOSLevel = (level) => {
  if (!level) return 'INFO';
  const l = level.toLowerCase();
  if (l === 'fault') return 'CRITICAL';
  if (l === 'error') return 'ERROR';
  if (l.includes('warn') || l === 'notice') return 'WARNING';
  return 'INFO';
};

/**
 * Run `log show` to fetch recent entries from the macOS Unified Log system.
 * We limit to the last 60 seconds and cap at 20 events to avoid blocking.
 */
const queryMacOSLog = (predicateFilter = null, maxEvents = 10) => {
  return new Promise((resolve) => {
    if (os.platform() !== 'darwin') {
      return resolve([]);
    }

    // Build command arguments
    // `log show --last 1m --style json --info --predicate <filter>`
    const args = [
      'show',
      '--last', '1m',         // last 1 minute
      '--style', 'json',
      '--info',               // include info-level events
    ];

    if (predicateFilter) {
      args.push('--predicate', predicateFilter);
    }

    // Set a strict timeout to avoid blocking the agent
    execFile('log', args, { timeout: 5000 }, (error, stdout, stderr) => {
      if (error) {
        // Suppress permission errors gracefully — common on non-admin accounts
        if (error.code === 'ENOENT') {
          logger.debug('macOS `log` command not found — skipping system log collection.');
        }
        return resolve([]);
      }

      try {
        const raw = stdout.trim();
        if (!raw || raw === '[]' || raw === '') return resolve([]);

        // `log show --style json` outputs an array of objects
        const parsed = JSON.parse(raw);
        const items = Array.isArray(parsed) ? parsed : [];
        // Apply our own maxEvents cap
        resolve(items.slice(0, maxEvents));
      } catch (parseErr) {
        resolve([]);
      }
    });
  });
};

const collectMacOSLogs = async () => {
  const events = [];

  if (os.platform() !== 'darwin') return events;

  try {
    // Collect error/fault level entries from all subsystems
    const rawItems = await queryMacOSLog('level >= error', 15);

    for (const item of rawItems) {
      if (!item) continue;

      // Build a unique key to prevent duplicates across polling cycles
      const timestamp = item.timestamp || '';
      const subsystem = item.subsystem || item.senderImagePath || '';
      const message = item.eventMessage || item.subsystemMessage || '';
      const key = `${timestamp}|${subsystem}|${message.substring(0, 60)}`;

      if (seenLogKeys.has(key)) continue;
      seenLogKeys.add(key);

      // Keep cache bounded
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
  } catch (err) {
    logger.debug(`macOS log collection error (non-critical): ${err.message}`);
  }

  return events;
};

module.exports = { collectMacOSLogs };
