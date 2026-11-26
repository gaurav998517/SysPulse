const crypto = require('crypto');
const Log = require('../models/Log');
const { broadcastEvent } = require('../sockets/socket');
const { createAlert } = require('./alert.service');

const computeFingerprint = (log) => {
  const content = `${log.machineId}|${log.source}|${log.eventId || ''}|${new Date(log.timestamp).getTime()}|${log.message}`;
  return crypto.createHash('sha256').update(content).digest('hex');
};

const ingestLogsBatch = async (logs = []) => {
  if (!Array.isArray(logs) || logs.length === 0) {
    return { ingested: 0, duplicates: 0 };
  }

  let ingestedCount = 0;
  let duplicateCount = 0;

  for (const item of logs) {
    const fingerprint = item.logFingerprint || computeFingerprint(item);

    // Deduplication check
    const existing = await Log.findOne({ logFingerprint: fingerprint });
    if (existing) {
      duplicateCount++;
      continue;
    }

    const logEntry = new Log({
      machineId: item.machineId,
      source: item.source || 'application',
      severity: item.severity || 'INFO',
      message: item.message,
      eventId: item.eventId || null,
      logFingerprint: fingerprint,
      metadata: item.metadata || {},
      timestamp: item.timestamp ? new Date(item.timestamp) : new Date(),
    });

    await logEntry.save();
    ingestedCount++;

    // Broadcast individual new log to dashboard
    broadcastEvent('new-log', logEntry);

    // If critical log, immediately generate an alert
    if (logEntry.severity === 'CRITICAL') {
      await createAlert({
        machineId: logEntry.machineId,
        type: 'LOG_CRITICAL_EVENT',
        severity: 'CRITICAL',
        message: `Critical event logged: ${logEntry.message.substring(0, 120)}`,
        metadata: { source: logEntry.source, eventId: logEntry.eventId },
      });
    }
  }

  return { ingested: ingestedCount, duplicates: duplicateCount };
};

const getLogs = async ({
  machineId,
  source,
  severity,
  search,
  page = 1,
  limit = 50,
}) => {
  const query = {};

  if (machineId) query.machineId = machineId;
  if (source && source !== 'all') query.source = source;
  if (severity && severity !== 'all') query.severity = severity;

  if (search && search.trim() !== '') {
    query.message = { $regex: search.trim(), $options: 'i' };
  }

  const pageNum = Math.max(1, parseInt(page, 10));
  const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10)));
  const skip = (pageNum - 1) * limitNum;

  const [logs, total] = await Promise.all([
    Log.find(query).sort({ timestamp: -1 }).skip(skip).limit(limitNum),
    Log.countDocuments(query),
  ]);

  return {
    logs,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      pages: Math.ceil(total / limitNum) || 1,
    },
  };
};

module.exports = {
  ingestLogsBatch,
  getLogs,
};
