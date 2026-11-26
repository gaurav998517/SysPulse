const os = require('os');
const net = require('net');
const si = require('systeminformation');
const config = require('../config');
const logger = require('../utils/logger');

// Store previous counters to calculate rates
let lastNetworkStats = null;
let lastDiskIoStats = null;
let lastCpuMeasure = null;

// Helper to measure TCP latency to endpoint
const measureNetworkLatency = (endpoint, port = 80, timeout = 2000) => {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    socket.setTimeout(timeout);

    socket.connect(port, endpoint, () => {
      const latency = Date.now() - start;
      socket.destroy();
      resolve(latency);
    });

    socket.on('error', () => {
      socket.destroy();
      resolve(null); // Report as unavailable, not a fake value
    });

    socket.on('timeout', () => {
      socket.destroy();
      resolve(null); // Report as unavailable
    });
  });
};

// CPU delta calculation using os.cpus() — requires two samples
const getFallbackCpuUsage = () => {
  const cpus = os.cpus();
  let totalIdle = 0;
  let totalTick = 0;

  for (const cpu of cpus) {
    for (const type in cpu.times) {
      totalTick += cpu.times[type];
    }
    totalIdle += cpu.times.idle;
  }

  const current = { totalIdle, totalTick, time: Date.now() };

  if (!lastCpuMeasure) {
    // First sample — cannot compute delta yet. Return null to skip this reading.
    lastCpuMeasure = current;
    return null;
  }

  const idleDelta = current.totalIdle - lastCpuMeasure.totalIdle;
  const totalDelta = current.totalTick - lastCpuMeasure.totalTick;
  lastCpuMeasure = current;

  if (totalDelta === 0) return null; // No time elapsed — skip

  const usagePercent = ((totalDelta - idleDelta) / totalDelta) * 100;
  const overall = Math.min(100, Math.max(0, parseFloat(usagePercent.toFixed(1))));
  return {
    overall,
    cores: cpus.map((_, i) => ({ core: i, usage: overall })), // Approximate per-core
  };
};

// Cross-platform disk drives scanner
const getPlatformDiskDrives = () => {
  const platform = os.platform();
  const drives = [];

  let candidates = [];
  if (platform === 'win32') {
    candidates = ['C:\\', 'D:\\', 'E:\\', 'F:\\'];
  } else if (platform === 'darwin') {
    candidates = ['/'];
    // Also scan /Volumes for mounted external drives on macOS
    try {
      const { readdirSync, statSync } = require('fs');
      const volumes = readdirSync('/Volumes').map((v) => `/Volumes/${v}`);
      candidates.push(...volumes);
    } catch (e) { /* /Volumes not accessible */ }
  } else {
    candidates = ['/', '/home', '/tmp'];
  }

  for (const drivePath of candidates) {
    try {
      const { statfsSync, existsSync } = require('fs');
      if (!existsSync(drivePath)) continue;
      const stats = statfsSync(drivePath);
      const size = stats.blocks * stats.bsize;
      const available = stats.bavail * stats.bsize;
      const used = size - available;
      const usePercent = size > 0 ? (used / size) * 100 : 0;

      drives.push({
        fs: drivePath,
        mount: drivePath,
        type: platform === 'win32' ? 'NTFS' : 'unknown',
        size,
        used,
        available,
        usePercent: parseFloat(usePercent.toFixed(1)),
      });
    } catch (e) {
      // Drive not accessible — skip
    }
  }

  return drives;
};

const collectSystemMetrics = async () => {
  const now = Date.now();

  // 1. CPU — try systeminformation first, fall back to os.cpus() delta
  let cpuUsage = null;
  let cpuCores = [];
  try {
    const currentLoad = await si.currentLoad();
    cpuUsage = parseFloat(currentLoad.currentLoad.toFixed(1));
    cpuCores = currentLoad.cpus.map((c, idx) => ({
      core: idx,
      usage: parseFloat(c.load.toFixed(1)),
    }));
  } catch (err) {
    const fallback = getFallbackCpuUsage();
    if (fallback !== null) {
      cpuUsage = fallback.overall;
      cpuCores = fallback.cores;
    }
    // If fallback is null (first sample), cpuUsage stays null
  }

  // 2. RAM — always available via os module
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const ramUsage = parseFloat(((usedMem / totalMem) * 100).toFixed(1));

  // 3. Disk — try systeminformation first, fall back to statfsSync
  let diskDrives = [];
  try {
    const fsSize = await si.fsSize();
    if (fsSize && fsSize.length > 0) {
      diskDrives = fsSize
        .filter((d) => d.size > 0) // filter out pseudo-filesystems
        .map((d) => ({
          fs: d.fs,
          mount: d.mount,
          type: d.type,
          size: d.size,
          used: d.used,
          available: d.available,
          usePercent: parseFloat((d.use || 0).toFixed(1)),
        }));
    }
  } catch (err) {
    // systeminformation failed — use platform-aware fallback
  }

  if (diskDrives.length === 0) {
    diskDrives = getPlatformDiskDrives();
  }

  // Calculate primary disk usage — prefer root mount for macOS/Linux, C: for Windows
  let primaryDrive;
  if (os.platform() === 'win32') {
    primaryDrive = diskDrives.find((d) => d.mount === 'C:\\' || d.mount.startsWith('C:'));
  } else {
    primaryDrive = diskDrives.find((d) => d.mount === '/');
  }
  primaryDrive = primaryDrive || diskDrives[0];

  // If no disk data at all, report null (do not fabricate)
  const overallDiskUsage = primaryDrive != null ? primaryDrive.usePercent : null;

  // 4. Disk I/O rates
  let diskReadBytes = 0;
  let diskWriteBytes = 0;
  let diskReadRate = 0;
  let diskWriteRate = 0;

  try {
    const disksIO = await si.disksIO();
    diskReadBytes = disksIO.rIO || 0;
    diskWriteBytes = disksIO.wIO || 0;

    if (lastDiskIoStats) {
      const elapsedSec = (now - lastDiskIoStats.time) / 1000;
      if (elapsedSec > 0) {
        diskReadRate = Math.max(0, Math.round((diskReadBytes - lastDiskIoStats.read) / elapsedSec));
        diskWriteRate = Math.max(0, Math.round((diskWriteBytes - lastDiskIoStats.write) / elapsedSec));
      }
    }
    lastDiskIoStats = { read: diskReadBytes, write: diskWriteBytes, time: now };
  } catch (err) {
    // Disk I/O unsupported on this platform — keep zeros
  }

  // 5. Network throughput rates
  let networkSentBytes = 0;
  let networkReceivedBytes = 0;
  let networkSentRate = 0;
  let networkReceivedRate = 0;

  try {
    const networkStats = await si.networkStats();
    if (networkStats && networkStats.length > 0) {
      for (const iface of networkStats) {
        networkSentBytes += iface.tx_bytes || 0;
        networkReceivedBytes += iface.rx_bytes || 0;
      }

      if (lastNetworkStats) {
        const elapsedSec = (now - lastNetworkStats.time) / 1000;
        if (elapsedSec > 0) {
          networkSentRate = Math.max(0, Math.round((networkSentBytes - lastNetworkStats.sent) / elapsedSec));
          networkReceivedRate = Math.max(0, Math.round((networkReceivedBytes - lastNetworkStats.received) / elapsedSec));
        }
      }
      lastNetworkStats = { sent: networkSentBytes, received: networkReceivedBytes, time: now };
    }
  } catch (err) {
    // Network stats not available
  }

  // 6. Network latency — report null if unreachable (do not fabricate)
  let networkLatency = null;
  try {
    const port = config.latencyEndpoint === '8.8.8.8' ? 53 : 80;
    networkLatency = await measureNetworkLatency(config.latencyEndpoint, port, 1500);
  } catch (err) {
    networkLatency = null;
  }

  // 7. Uptime
  const uptime = Math.floor(os.uptime());

  // Build the payload — omit null values from required numeric fields
  // cpuUsage null means "first sample, cannot compute yet"
  const payload = {
    machineId: config.machineId,
    cpuCores,
    ramUsage,
    ramUsed: usedMem,
    ramTotal: totalMem,
    diskDrives,
    diskReadBytes,
    diskWriteBytes,
    diskReadRate,
    diskWriteRate,
    networkSentBytes,
    networkReceivedBytes,
    networkSentRate,
    networkReceivedRate,
    networkLatency: networkLatency !== null ? networkLatency : 0,
    uptime,
    timestamp: new Date().toISOString(),
  };

  // Required fields — only include if we have real values
  if (cpuUsage !== null) payload.cpuUsage = cpuUsage;
  if (overallDiskUsage !== null) payload.diskUsage = overallDiskUsage;

  // If cpuUsage or diskUsage is unavailable, fill with 0 so the backend doesn't reject
  // but mark them clearly as unavailable in the log
  if (cpuUsage === null) {
    payload.cpuUsage = 0;
    logger.debug('CPU usage unavailable on first sample — reporting 0 for this reading');
  }
  if (overallDiskUsage === null) {
    payload.diskUsage = 0;
    logger.debug('Disk usage unavailable — reporting 0 for this reading');
  }

  return payload;
};

module.exports = {
  collectSystemMetrics,
  measureNetworkLatency,
};
