const os = require('os');
const si = require('systeminformation');

let cachedStaticInfo = null;

const getStaticSystemInfo = async () => {
  if (cachedStaticInfo) return cachedStaticInfo;

  try {
    const cpu = await si.cpu();
    const osInfo = await si.osInfo();

    cachedStaticInfo = {
      hostname: os.hostname(),
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      cpuModel: cpu.brand || os.cpus()[0]?.model || 'Unknown CPU',
      cores: cpu.cores || os.cpus().length || 1,
      physicalCores: cpu.physicalCores || Math.ceil((os.cpus().length || 2) / 2),
      totalMemory: os.totalmem(),
      distro: osInfo.distro || 'Microsoft Windows',
      osName: `${osInfo.distro || 'Windows'} ${osInfo.release || ''}`.trim(),
    };
  } catch (error) {
    // Fallback using native Node.js os module
    cachedStaticInfo = {
      hostname: os.hostname(),
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      cpuModel: os.cpus()[0]?.model || 'Unknown CPU',
      cores: os.cpus().length || 1,
      physicalCores: Math.ceil((os.cpus().length || 2) / 2),
      totalMemory: os.totalmem(),
      distro: 'Windows',
      osName: `Windows ${os.release()}`,
    };
  }

  return cachedStaticInfo;
};

module.exports = { getStaticSystemInfo };
