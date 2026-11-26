const crypto = require('crypto');
const Log = require('../models/Log');
const { broadcastEvent } = require('../sockets/socket');
const { createAlert } = require('./alert.service');

const computeFingerprint = (log) => {
  const content = `${log.machineId}|${log.source}|${log.eventId || ''}|${new Date(log.timestamp).getTime()}|${log.message}`;
  return crypto.createHash('sha256').update(content).digest('hex');
};

// Escape special regex characters to prevent ReDoS attacks
const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ─── Efficient bulk log ingestion with DB-level deduplication ────────────────
const ingestLogsBatch = async (logs = []) => {
  if (!Array.isArray(logs) || logs.length === 0) {
    return { ingested: 0, duplicates: 0 };
  }

  // 1. Compute fingerprints for all incoming logs
  const enriched = logs.map((item) => ({
    ...item,
    fingerprint: item.logFingerprint || computeFingerprint(item),
  }));

  // 2. Batch-query all existing fingerprints in one DB round-trip
  const incomingFingerprints = enriched.map((e) => e.fingerprint);
  const existingDocs = await Log.find(
    { logFingerprint: { $in: incomingFingerprints } },
    { logFingerprint: 1 }
  ).lean();
  const existingSet = new Set(existingDocs.map((d) => d.logFingerprint));

  // 3. Filter to only new logs
  const newLogs = enriched.filter((e) => !existingSet.has(e.fingerprint));
  const duplicateCount = enriched.length - newLogs.length;

  if (newLogs.length === 0) {
    return { ingested: 0, duplicates: duplicateCount };
  }

  // 4. Build MongoDB documents
  const docs = newLogs.map((item) => ({
    machineId: item.machineId,
    source: item.source || 'application',
    severity: item.severity || 'INFO',
    message: item.message,
    eventId: item.eventId || null,
    logFingerprint: item.fingerprint,
    metadata: item.metadata || {},
    timestamp: item.timestamp ? new Date(item.timestamp) : new Date(),
  }));

  // 5. Bulk insert with ordered:false so duplicates don't block the whole batch
  let insertedDocs = [];
  try {
    const result = await Log.insertMany(docs, { ordered: false });
    insertedDocs = result;
  } catch (bulkError) {
    // E11000 = duplicate key error — some docs were already inserted by concurrent request
    if (bulkError.code === 11000 || bulkError.name === 'BulkWriteError') {
      insertedDocs = bulkError.insertedDocs || [];
    } else {
      throw bulkError;
    }
  }

  // 6. Broadcast each new log to dashboard and trigger critical alerts
  for (const logEntry of insertedDocs) {
    broadcastEvent('new-log', logEntry);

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

  return { ingested: insertedDocs.length, duplicates: duplicateCount };
};

// ─── Query logs with pagination ───────────────────────────────────────────────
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
    // Escape user input to prevent ReDoS
    const escaped = escapeRegex(search.trim());
    query.message = { $regex: escaped, $options: 'i' };
  }

  const pageNum = Math.max(1, parseInt(page, 10));
  const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10)));
  const skip = (pageNum - 1) * limitNum;

  const [logs, total] = await Promise.all([
    Log.find(query).sort({ timestamp: -1 }).skip(skip).limit(limitNum).lean(),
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
