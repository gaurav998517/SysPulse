const os = require('os');
const net = require('net');
const si = require('systeminformation');
const config = require('../config');
const logger = require('../utils/logger');

// Store previous counters to calculate rates
let lastNetworkStats = null;
let lastDiskIoStats = null;
let lastCpuMeasure = null;

// macOS APFS synthetic/system utility mounts that are not independent user storage
const MACOS_EXCLUDED_MOUNTS = new Set([
  '/System/Volumes/VM',
  '/System/Volumes/Preboot',
  '/System/Volumes/Update',
  '/System/Volumes/xarts',
  '/System/Volumes/iSCPreboot',
  '/System/Volumes/Hardware',
  '/System/Volumes/Baseband',
  '/Volumes/Recovery',
  '/dev',
]);

const LINUX_EXCLUDED_FS_TYPES = new Set([
  'tmpfs',
  'devtmpfs',
  'squashfs',
  'overlay',
  'proc',
  'sysfs',
  'cgroup',
  'cgroup2',
  'devpts',
  'securityfs',
  'pstore',
]);

/**
 * Filter, classify, and deduplicate disk volumes for the current OS.
 */
const filterAndClassifyDisks = (rawDrives, platform = os.platform()) => {
  if (!Array.isArray(rawDrives)) return [];

  const seenMounts = new Set();
  const result = [];

  for (const d of rawDrives) {
    if (!d || !d.mount || !d.size || d.size <= 0) continue;

    const mount = d.mount;
    const fsName = d.fs || '';
    const fsType = (d.type || '').toLowerCase();

    if (seenMounts.has(mount)) continue;

    if (platform === 'darwin') {
      if (
        MACOS_EXCLUDED_MOUNTS.has(mount) ||
        mount.startsWith('/System/Volumes/Update/') ||
        mount.startsWith('/private/var/vm') ||
        fsName === 'devfs' ||
        fsName.startsWith('map ')
      ) {
        continue;
      }
    } else if (platform === 'linux') {
      if (
        LINUX_EXCLUDED_FS_TYPES.has(fsType) ||
        mount.startsWith('/snap/') ||
        mount.startsWith('/sys') ||
        mount.startsWith('/proc') ||
        mount === '/boot/efi'
      ) {
        continue;
      }
    }

    seenMounts.add(mount);

    // Classify volume role
    let role = 'data';
    if (platform === 'darwin') {
      if (mount === '/') role = 'system';
      else if (mount === '/System/Volumes/Data') role = 'data';
      else if (mount.startsWith('/Volumes/')) role = 'external';
    } else if (platform === 'win32') {
      if (mount.toUpperCase().startsWith('C:')) role = 'system';
      else role = d.type === 'Removable Disk' ? 'external' : 'data';
    } else {
      if (mount === '/') role = 'system';
      else if (mount.startsWith('/mnt/') || mount.startsWith('/media/')) role = 'external';
    }

    const usePercent = typeof d.usePercent === 'number'
      ? d.usePercent
      : typeof d.use === 'number'
        ? parseFloat(d.use.toFixed(1))
        : (d.size > 0 && typeof d.used === 'number'
            ? parseFloat(((d.used / d.size) * 100).toFixed(1))
            : null);

    if (usePercent === null) continue;

    result.push({
      fs: fsName || mount,
      mount,
      type: d.type || 'unknown',
      role,
      size: d.size,
      used: d.used ?? 0,
      available: d.available ?? 0,
      usePercent: Math.min(100, Math.max(0, parseFloat(usePercent.toFixed(1)))),
    });
  }

  return result;
};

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
    lastCpuMeasure = current;
    return null;
  }

  const idleDelta = current.totalIdle - lastCpuMeasure.totalIdle;
  const totalDelta = current.totalTick - lastCpuMeasure.totalTick;
  lastCpuMeasure = current;

  if (totalDelta === 0) return null;

  const usagePercent = ((totalDelta - idleDelta) / totalDelta) * 100;
  const overall = Math.min(100, Math.max(0, parseFloat(usagePercent.toFixed(1))));
  return {
    overall,
    cores: cpus.map((_, i) => ({ core: i, usage: overall })),
  };
};

// Cross-platform disk drives fallback scanner using fs.statfsSync
const getPlatformDiskDrives = () => {
  const platform = os.platform();
  const rawDrives = [];

  let candidates = [];
  if (platform === 'win32') {
    candidates = ['C:\\', 'D:\\', 'E:\\', 'F:\\'];
  } else if (platform === 'darwin') {
    candidates = ['/', '/System/Volumes/Data'];
    try {
      const { readdirSync } = require('fs');
      const volumes = readdirSync('/Volumes').map((v) => `/Volumes/${v}`);
      candidates.push(...volumes);
    } catch (e) { /* /Volumes not accessible */ }
  } else {
    candidates = ['/', '/home', '/var'];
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

      rawDrives.push({
        fs: drivePath,
        mount: drivePath,
        type: platform === 'win32' ? 'NTFS' : platform === 'darwin' ? 'APFS' : 'ext4',
        size,
        used,
        available,
        usePercent: parseFloat(usePercent.toFixed(1)),
      });
    } catch (e) {
      // Drive not accessible — skip
    }
  }

  return filterAndClassifyDisks(rawDrives, platform);
};

const collectSystemMetrics = async () => {
  const now = Date.now();
  const platform = os.platform();

  // 1. CPU — try systeminformation first, fall back to os.cpus() delta
  let cpuUsage = null;
  let cpuCores = [];
  try {
    const currentLoad = await si.currentLoad();
    if (typeof currentLoad?.currentLoad === 'number' && !Number.isNaN(currentLoad.currentLoad)) {
      cpuUsage = parseFloat(currentLoad.currentLoad.toFixed(1));
      cpuCores = (currentLoad.cpus || []).map((c, idx) => ({
        core: idx,
        usage: parseFloat((c.load ?? 0).toFixed(1)),
      }));
    }
  } catch (err) {
    const fallback = getFallbackCpuUsage();
    if (fallback !== null) {
      cpuUsage = fallback.overall;
      cpuCores = fallback.cores;
    }
  }

  // 2. RAM — always available via os module
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const ramUsage = totalMem > 0 ? parseFloat(((usedMem / totalMem) * 100).toFixed(1)) : null;

  // 3. Disk — collect all relevant volumes, filtering synthetic/duplicate mounts
  let diskDrives = [];
  try {
    const fsSize = await si.fsSize();
    if (fsSize && fsSize.length > 0) {
      diskDrives = filterAndClassifyDisks(fsSize, platform);
    }
  } catch (err) {
    logger.debug(`si.fsSize failed, using fallback scanner: ${err.message}`);
  }

  if (diskDrives.length === 0) {
    diskDrives = getPlatformDiskDrives();
  }

  // Primary disk summary: on macOS prefer /System/Volumes/Data (user data volume) over / (sealed OS)
  let primaryDrive;
  if (platform === 'win32') {
    primaryDrive = diskDrives.find((d) => d.mount === 'C:\\' || d.mount.toUpperCase().startsWith('C:'));
  } else if (platform === 'darwin') {
    primaryDrive = diskDrives.find((d) => d.mount === '/System/Volumes/Data') || diskDrives.find((d) => d.mount === '/');
  } else {
    primaryDrive = diskDrives.find((d) => d.mount === '/');
  }
  primaryDrive = primaryDrive || diskDrives[0];

  // Report null explicitly if no disk data could be collected (never fabricate)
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
    // Disk I/O unsupported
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

  if (cpuUsage === null) {
    logger.debug('CPU usage unavailable for this sample — reporting null');
  }
  if (overallDiskUsage === null) {
    logger.debug('Disk usage unavailable for this sample — reporting null');
  }

  return {
    machineId: config.machineId,
    cpuUsage,
    cpuCores,
    ramUsage,
    ramUsed: usedMem,
    ramTotal: totalMem,
    diskUsage: overallDiskUsage,
    diskDrives,
    diskReadBytes,
    diskWriteBytes,
    diskReadRate,
    diskWriteRate,
    networkSentBytes,
    networkReceivedBytes,
    networkSentRate,
    networkReceivedRate,
    networkLatency,
    uptime,
    timestamp: new Date().toISOString(),
  };
};

module.exports = {
  collectSystemMetrics,
  measureNetworkLatency,
  filterAndClassifyDisks,
};
