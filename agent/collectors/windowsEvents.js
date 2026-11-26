const { execFile } = require('child_process');
const os = require('os');
const config = require('../config');
const logger = require('../utils/logger');

// Cache to prevent duplicate event collection across polling cycles
const seenEventKeys = new Set();

// Map Windows event levels to SysPulse severity
const mapWindowsLevel = (levelDisplayName, levelId) => {
  if (levelDisplayName) {
    const l = levelDisplayName.toLowerCase();
    if (l.includes('crit')) return 'CRITICAL';
    if (l.includes('err')) return 'ERROR';
    if (l.includes('warn')) return 'WARNING';
    if (l.includes('info')) return 'INFO';
  }
  if (levelId === 1) return 'CRITICAL';
  if (levelId === 2) return 'ERROR';
  if (levelId === 3) return 'WARNING';
  return 'INFO';
};

// Safe controlled PowerShell script using fixed parameters (no string interpolation of user input)
const buildPsScript = (logName, maxEvents = 10) => {
  // logName is controlled by our own code, not user input — safe
  return `
$ErrorActionPreference = 'SilentlyContinue'
try {
  $events = Get-WinEvent -FilterHashtable @{LogName='${logName}'; StartTime=(Get-Date).AddMinutes(-5)} -MaxEvents ${maxEvents} -ErrorAction Stop
  $list = @()
  foreach ($e in $events) {
    $msg = if ($e.Message) { $e.Message.Replace("\`r", " ").Replace("\`n", " ") } else { "Windows Event recorded" }
    if ($msg.Length -gt 250) { $msg = $msg.Substring(0, 247) + "..." }
    $list += [PSCustomObject]@{
      Id = $e.Id
      ProviderName = $e.ProviderName
      Level = $e.Level
      LevelDisplayName = $e.LevelDisplayName
      TimeCreated = $e.TimeCreated.ToString("o")
      Message = $msg
    }
  }
  $list | ConvertTo-Json -Compress
} catch {
  Write-Output "[]"
}
`.trim();
};

const queryWindowsLog = (logName = 'Application', maxEvents = 10) => {
  return new Promise((resolve) => {
    const script = buildPsScript(logName, maxEvents);
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: 4000, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          // Suppress: non-elevated permissions or log channel unavailable
          return resolve([]);
        }

        try {
          const raw = stdout.trim();
          if (!raw || raw === '[]') return resolve([]);
          const parsed = JSON.parse(raw);
          const items = Array.isArray(parsed) ? parsed : [parsed];
          resolve(items);
        } catch (parseErr) {
          resolve([]);
        }
      }
    );
  });
};

const collectWindowsEvents = async () => {
  // Platform guard — only run on Windows
  if (os.platform() !== 'win32') {
    return [];
  }

  const events = [];

  try {
    const [appEvents, sysEvents] = await Promise.all([
      queryWindowsLog('Application', 5),
      queryWindowsLog('System', 5),
    ]);

    const combined = [...appEvents, ...sysEvents];

    for (const item of combined) {
      if (!item || !item.Id) continue;
      const key = `${item.Id}|${item.ProviderName}|${item.TimeCreated}`;

      if (seenEventKeys.has(key)) continue;
      seenEventKeys.add(key);

      // Keep cache bounded
      if (seenEventKeys.size > 2000) seenEventKeys.clear();

      const severity = mapWindowsLevel(item.LevelDisplayName, item.Level);

      events.push({
        machineId: config.machineId,
        source: 'windows',
        severity,
        message: `[${item.ProviderName || 'WinEvent'}] ${item.Message || 'Windows Event'}`,
        eventId: String(item.Id),
        metadata: {
          provider: item.ProviderName,
          originalLevel: item.LevelDisplayName || item.Level,
        },
        timestamp: item.TimeCreated
          ? new Date(item.TimeCreated).toISOString()
          : new Date().toISOString(),
      });
    }
  } catch (err) {
    logger.debug(`Windows Event collection handled gracefully: ${err.message}`);
  }

  return events;
};

module.exports = {
  collectWindowsEvents,
  mapWindowsLevel,
};
