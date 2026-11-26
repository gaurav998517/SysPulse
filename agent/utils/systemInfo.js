const os = require('os');
const si = require('systeminformation');

let cachedStaticInfo = null;

const getStaticSystemInfo = async () => {
  if (cachedStaticInfo) return cachedStaticInfo;

  const platform = os.platform(); // 'win32', 'darwin', 'linux'

  // Map Node.js platform strings to human-readable names
  const platformNames = {
    win32: 'Windows',
    darwin: 'macOS',
    linux: 'Linux',
  };

  try {
    const [cpu, osInfo] = await Promise.all([
      si.cpu(),
      si.osInfo(),
    ]);

    cachedStaticInfo = {
      hostname: os.hostname(),
      platform,
      platformName: platformNames[platform] || platform,
      release: os.release(),
      arch: os.arch(),
      cpuModel: cpu.brand || os.cpus()[0]?.model || 'Unknown CPU',
      cores: cpu.cores || os.cpus().length || 1,
      physicalCores: cpu.physicalCores || Math.ceil((os.cpus().length || 2) / 2),
      totalMemory: os.totalmem(),
      distro: osInfo.distro || platformNames[platform] || platform,
      osName: `${osInfo.distro || platformNames[platform] || platform} ${osInfo.release || os.release()}`.trim(),
    };
  } catch (error) {
    // Fallback using native Node.js os module only
    cachedStaticInfo = {
      hostname: os.hostname(),
      platform,
      platformName: platformNames[platform] || platform,
      release: os.release(),
      arch: os.arch(),
      cpuModel: os.cpus()[0]?.model || 'Unknown CPU',
      cores: os.cpus().length || 1,
      physicalCores: Math.ceil((os.cpus().length || 2) / 2),
      totalMemory: os.totalmem(),
      distro: platformNames[platform] || platform,
      osName: `${platformNames[platform] || platform} ${os.release()}`.trim(),
    };
  }

  return cachedStaticInfo;
};

module.exports = { getStaticSystemInfo };
