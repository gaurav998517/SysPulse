const { execFile } = require('child_process');
const os = require('os');
const config = require('../config');
const logger = require('../utils/logger');

// Track highest Event RecordId per channel to prevent duplicate or missed events
const lastRecordIds = new Map(); // channel -> number
const seenEventKeys = new Set();

const windowsCollectorStatus = {
  running: os.platform() === 'win32',
  channels: [],
  lastCollectionTime: null,
  lastEventCount: 0,
  lastError: null,
};

// Map Windows event levels to SysPulse severity
// Critical -> CRITICAL, Error -> ERROR, Warning -> WARNING, Information -> INFO, Verbose -> DEBUG
const mapWindowsLevel = (levelDisplayName, levelId) => {
  if (levelDisplayName) {
    const l = String(levelDisplayName).toLowerCase().trim();
    if (l.includes('crit')) return 'CRITICAL';
    if (l.includes('err')) return 'ERROR';
    if (l.includes('warn')) return 'WARNING';
    if (l.includes('verb') || l.includes('debug')) return 'DEBUG';
    if (l.includes('info')) return 'INFO';
  }
  if (levelId === 1) return 'CRITICAL';
  if (levelId === 2) return 'ERROR';
  if (levelId === 3) return 'WARNING';
  if (levelId === 5) return 'DEBUG';
  return 'INFO';
};

const getConfiguredChannels = () => {
  const raw = process.env.WINDOWS_LOG_CHANNELS || 'Application,System';
  return raw.split(',').map((c) => c.trim()).filter((c) => /^[a-zA-Z0-9 _/-]+$/.test(c));
};

// Safe controlled PowerShell script using RecordId tracking when available
const buildPsScript = (logName, minRecordId = null, maxEvents = 15) => {
  const recordFilter = minRecordId != null
    ? `$events = Get-WinEvent -LogName '${logName}' -MaxEvents ${maxEvents} -ErrorAction Stop | Where-Object { $_.RecordId -gt ${Number(minRecordId)} }`
    : `$events = Get-WinEvent -FilterHashtable @{LogName='${logName}'; StartTime=(Get-Date).AddMinutes(-5)} -MaxEvents ${maxEvents} -ErrorAction Stop`;

  return `
$ErrorActionPreference = 'Stop'
try {
  ${recordFilter}
  $list = @()
  foreach ($e in $events) {
    $msg = if ($e.Message) { $e.Message.Replace("\`r", " ").Replace("\`n", " ") } else { "Windows Event recorded" }
    if ($msg.Length -gt 280) { $msg = $msg.Substring(0, 277) + "..." }
    $list += [PSCustomObject]@{
      Id = $e.Id
      RecordId = $e.RecordId
      ProviderName = $e.ProviderName
      Level = $e.Level
      LevelDisplayName = $e.LevelDisplayName
      TimeCreated = $e.TimeCreated.ToString("o")
      Message = $msg
    }
  }
  if ($list.Count -eq 0) { Write-Output "[]" } else { $list | ConvertTo-Json -Compress }
} catch {
  if ($_.Exception.Message -match "No events were found") {
    Write-Output "[]"
  } else {
    Write-Error $_.Exception.Message
  }
}
`.trim();
};

const queryWindowsLog = (logName = 'Application', maxEvents = 15) => {
  return new Promise((resolve) => {
    const minRecordId = lastRecordIds.get(logName) ?? null;
    const script = buildPsScript(logName, minRecordId, maxEvents);

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: 6000, maxBuffer: 5 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          const msg = (stderr || error.message || '').trim().slice(0, 200);
          windowsCollectorStatus.lastError = `${logName}: ${msg}`;
          return resolve([]);
        }

        try {
          const raw = stdout.trim();
          if (!raw || raw === '[]') return resolve([]);
          const parsed = JSON.parse(raw);
          const items = Array.isArray(parsed) ? parsed : [parsed];
          resolve(items);
        } catch (parseErr) {
          windowsCollectorStatus.lastError = `${logName}: JSON parse error`;
          resolve([]);
        }
      }
    );
  });
};

const collectWindowsEvents = async () => {
  if (os.platform() !== 'win32') {
    return [];
  }

  const channels = getConfiguredChannels();
  windowsCollectorStatus.running = true;
  windowsCollectorStatus.channels = channels;
  windowsCollectorStatus.lastCollectionTime = new Date().toISOString();
  windowsCollectorStatus.lastError = null;

  const events = [];

  try {
    const results = await Promise.all(
      channels.map(async (ch) => ({ channel: ch, items: await queryWindowsLog(ch, 10) }))
    );

    for (const { channel, items } of results) {
      let maxRecId = lastRecordIds.get(channel) ?? 0;

      for (const item of items) {
        if (!item || item.Id == null) continue;
        if (typeof item.RecordId === 'number' && item.RecordId > maxRecId) {
          maxRecId = item.RecordId;
        }

        const key = `${channel}|${item.RecordId || item.Id}|${item.ProviderName}|${item.TimeCreated}`;
        if (seenEventKeys.has(key)) continue;
        seenEventKeys.add(key);
        if (seenEventKeys.size > 3000) seenEventKeys.clear();

        const originalLevel = item.LevelDisplayName || (item.Level != null ? String(item.Level) : 'Information');
        const severity = mapWindowsLevel(item.LevelDisplayName, item.Level);

        events.push({
          machineId: config.machineId,
          source: 'windows',
          severity,
          originalSeverity: String(originalLevel),
          message: `[${channel}/${item.ProviderName || 'WinEvent'}] ${item.Message || 'Windows Event'}`,
          eventId: String(item.Id),
          metadata: {
            channel,
            recordId: item.RecordId ?? null,
            provider: item.ProviderName,
            originalLevel,
          },
          timestamp: item.TimeCreated
            ? new Date(item.TimeCreated).toISOString()
            : new Date().toISOString(),
        });
      }

      if (maxRecId > 0) {
        lastRecordIds.set(channel, maxRecId);
      }
    }

    windowsCollectorStatus.lastEventCount = events.length;
  } catch (err) {
    windowsCollectorStatus.lastError = err.message;
    logger.debug(`Windows Event collection handled gracefully: ${err.message}`);
  }

  return events;
};

module.exports = {
  collectWindowsEvents,
  mapWindowsLevel,
  getWindowsCollectorStatus: () => ({ ...windowsCollectorStatus }),
};
