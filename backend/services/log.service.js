const crypto = require('crypto');
const Log = require('../models/Log');
const Machine = require('../models/Machine');
const { emitLogNew } = require('../sockets/socket');
const { createAlert } = require('./alert.service');

const VALID_SOURCES = new Set(['application', 'windows', 'macos', 'system']);

const normalizeSeverity = (sev) => {
  if (!sev || typeof sev !== 'string') return 'INFO';
  const upper = sev.trim().toUpperCase();
  if (upper === 'CRITICAL' || upper === 'CRIT' || upper === 'FATAL' || upper === 'FAULT') return 'CRITICAL';
  if (upper === 'ERROR' || upper === 'ERR') return 'ERROR';
  if (upper === 'WARNING' || upper === 'WARN' || upper === 'NOTICE') return 'WARNING';
  if (upper === 'DEBUG' || upper === 'VERBOSE' || upper === 'TRACE') return 'DEBUG';
  if (upper === 'INFO' || upper === 'INFORMATION' || upper === 'DEFAULT') return 'INFO';
  // Unknown severities default safely to INFO — never convert everything to ERROR
  return 'INFO';
};

const normalizeSource = (src) => {
  if (!src || typeof src !== 'string') return 'application';
  const lower = src.trim().toLowerCase();
  return VALID_SOURCES.has(lower) ? lower : 'application';
};

const normalizeTimestamp = (ts) => {
  if (!ts) return new Date();
  const d = new Date(ts);
  return isNaN(d.getTime()) ? new Date() : d;
};

const computeFingerprint = (log) => {
  const tsMs = normalizeTimestamp(log.timestamp).getTime();
  const content = `${log.machineId}|${log.source}|${log.eventId || ''}|${tsMs}|${log.message}`;
  return crypto.createHash('sha256').update(content).digest('hex');
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Resolve machine identities for a set of machineIds
const resolveMachineMap = async (machineIds) => {
  if (!machineIds || machineIds.length === 0) return new Map();
  try {
    const machines = await Machine.find({ machineId: { $in: machineIds } }).lean();
    return new Map(machines.map((m) => [m.machineId, m]));
  } catch (err) {
    return new Map();
  }
};

// ─── Bulk log ingestion with per-entry validation, DB deduplication & 'log:new' emission ───
const ingestLogsBatch = async (logs = []) => {
  if (!Array.isArray(logs) || logs.length === 0) {
    return { ingested: 0, duplicates: 0, rejected: 0, errors: [] };
  }

  // 1. Validate & normalize each entry independently (never drop whole batch for 1 bad item)
  const validItems = [];
  const errors = [];

  for (let i = 0; i < logs.length; i++) {
    const item = logs[i];
    if (!item || typeof item !== 'object') {
      errors.push({ index: i, reason: 'Log entry must be an object' });
      continue;
    }
    if (!item.machineId || typeof item.machineId !== 'string' || !item.machineId.trim()) {
      errors.push({ index: i, reason: 'machineId is required' });
      continue;
    }
    if (!item.message || typeof item.message !== 'string' || !item.message.trim()) {
      errors.push({ index: i, reason: 'message is required' });
      continue;
    }

    const normalized = {
      machineId: item.machineId.trim(),
      source: normalizeSource(item.source),
      severity: normalizeSeverity(item.severity),
      originalSeverity: item.originalSeverity ? String(item.originalSeverity) : (item.severity ? String(item.severity) : null),
      message: item.message.trim(),
      eventId: item.eventId != null ? String(item.eventId) : null,
      metadata: item.metadata && typeof item.metadata === 'object' ? item.metadata : {},
      timestamp: normalizeTimestamp(item.timestamp),
    };
    normalized.fingerprint = item.logFingerprint || computeFingerprint(normalized);
    validItems.push(normalized);
  }

  if (validItems.length === 0) {
    return { ingested: 0, duplicates: 0, rejected: errors.length, errors };
  }

  // 2. Batch-query existing fingerprints
  const incomingFingerprints = validItems.map((e) => e.fingerprint);
  const existingDocs = await Log.find(
    { logFingerprint: { $in: incomingFingerprints } },
    { logFingerprint: 1 }
  ).lean();
  const existingSet = new Set(existingDocs.map((d) => d.logFingerprint));

  // 3. Filter out duplicates
  const newLogs = validItems.filter((e) => !existingSet.has(e.fingerprint));
  const duplicateCount = validItems.length - newLogs.length;

  if (newLogs.length === 0) {
    return { ingested: 0, duplicates: duplicateCount, rejected: errors.length, errors };
  }

  // 4. Build MongoDB documents
  const docs = newLogs.map((item) => ({
    machineId: item.machineId,
    source: item.source,
    severity: item.severity,
    originalSeverity: item.originalSeverity,
    message: item.message,
    eventId: item.eventId,
    logFingerprint: item.fingerprint,
    metadata: item.metadata,
    timestamp: item.timestamp,
  }));

  // 5. Bulk insert with ordered:false
  let insertedDocs = [];
  try {
    insertedDocs = await Log.insertMany(docs, { ordered: false });
  } catch (bulkError) {
    if (bulkError.code === 11000 || bulkError.name === 'BulkWriteError') {
      insertedDocs = bulkError.insertedDocs || [];
    } else {
      throw bulkError;
    }
  }

  // 6. Resolve machine identities & emit standardized 'log:new' only after successful DB write
  const machineIds = [...new Set(insertedDocs.map((d) => d.machineId))];
  const machineMap = await resolveMachineMap(machineIds);

  for (const logEntry of insertedDocs) {
    const machine = machineMap.get(logEntry.machineId);
    const payload = {
      _id: logEntry._id,
      machineId: logEntry.machineId,
      hostname: machine?.hostname || 'Unknown Machine',
      operatingSystem: machine?.operatingSystem || 'Unknown',
      timestamp: logEntry.timestamp,
      severity: logEntry.severity,
      originalSeverity: logEntry.originalSeverity || null,
      source: logEntry.source,
      eventId: logEntry.eventId || null,
      message: logEntry.message,
      metadata: logEntry.metadata || {},
    };

    emitLogNew(logEntry.machineId, payload);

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

  return {
    ingested: insertedDocs.length,
    duplicates: duplicateCount,
    rejected: errors.length,
    errors,
  };
};

// ─── Query historical logs with pagination & machine enrichment ──────────────
const getLogs = async ({
  machineId,
  source,
  severity,
  search,
  startDate,
  endDate,
  page = 1,
  limit = 50,
}) => {
  const query = {};

  if (machineId && machineId !== 'all') query.machineId = machineId;
  if (source && source !== 'all') query.source = source;
  if (severity && severity !== 'all') query.severity = severity;

  if (startDate || endDate) {
    query.timestamp = {};
    if (startDate) query.timestamp.$gte = new Date(startDate);
    if (endDate) query.timestamp.$lte = new Date(endDate);
  }

  if (search && search.trim() !== '') {
    const escaped = escapeRegex(search.trim());
    query.message = { $regex: escaped, $options: 'i' };
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
  const skip = (pageNum - 1) * limitNum;

  const [logs, total] = await Promise.all([
    Log.find(query).sort({ timestamp: -1 }).skip(skip).limit(limitNum).lean(),
    Log.countDocuments(query),
  ]);

  const machineMap = await resolveMachineMap([...new Set(logs.map((l) => l.machineId))]);
  const enrichedLogs = logs.map((l) => {
    const m = machineMap.get(l.machineId);
    return {
      ...l,
      hostname: m?.hostname || 'Unknown Machine',
      operatingSystem: m?.operatingSystem || 'Unknown',
    };
  });

  return {
    logs: enrichedLogs,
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
  normalizeSeverity,
  normalizeSource,
};
