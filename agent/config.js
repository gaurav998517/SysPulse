require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });
const os = require('os');
const crypto = require('crypto');

// ─── Startup environment validation ───────────────────────────────────────────
const REQUIRED_ENV = ['BACKEND_URL', 'AGENT_API_KEY'];
const missingEnv = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missingEnv.length > 0) {
  console.error(`\n[Agent Config Error] Missing required environment variables: ${missingEnv.join(', ')}`);
  console.error('  Copy agent/.env.example to agent/.env and fill in the values.\n');
  process.exit(1);
}

/**
 * Generate a deterministic, hardware-derived machine ID when MACHINE_ID is not
 * explicitly configured. Uses hostname, platform, architecture, and primary
 * non-internal MAC address so each physical device has a stable unique ID.
 */
const deriveStableMachineId = () => {
  const platform = os.platform();
  const prefix = platform === 'darwin' ? 'mac' : platform === 'win32' ? 'win' : 'linux';
  const interfaces = os.networkInterfaces();
  const macs = Object.values(interfaces)
    .flat()
    .filter((iface) => iface && !iface.internal && iface.mac && iface.mac !== '00:00:00:00:00:00')
    .map((iface) => iface.mac)
    .sort();

  const fingerprintSource = `${os.hostname()}|${platform}|${os.arch()}|${macs[0] || 'no-mac'}`;
  const shortHash = crypto.createHash('sha256').update(fingerprintSource).digest('hex').slice(0, 8);
  const safeHost = os.hostname().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').slice(0, 24);
  return `${prefix}-${safeHost}-${shortHash}`;
};

// Preserve explicitly configured MACHINE_ID; derive stable hardware ID if unset or 'auto'
const configuredId = (process.env.MACHINE_ID || '').trim();
const machineId = configuredId && configuredId.toLowerCase() !== 'auto'
  ? configuredId
  : deriveStableMachineId();

module.exports = {
  backendUrl: process.env.BACKEND_URL,
  agentApiKey: process.env.AGENT_API_KEY,
  machineId,
  hostname: os.hostname(),
  platform: os.platform(), // 'win32' | 'darwin' | 'linux'
  metricsIntervalMs: parseInt(process.env.METRICS_INTERVAL_MS, 10) || 5000,
  heartbeatIntervalMs: parseInt(process.env.HEARTBEAT_INTERVAL_MS, 10) || 15000,
  commandPollIntervalMs: parseInt(process.env.COMMAND_POLL_INTERVAL_MS, 10) || 3000,
  latencyEndpoint: process.env.LATENCY_ENDPOINT || '8.8.8.8',
  appLogPath: process.env.APP_LOG_PATH || './sample-app.log',
  deriveStableMachineId,
};
