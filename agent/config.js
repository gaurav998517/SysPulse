require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });
const os = require('os');

// ─── Startup environment validation ───────────────────────────────────────────
const REQUIRED_ENV = ['BACKEND_URL', 'AGENT_API_KEY', 'MACHINE_ID'];
const missingEnv = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missingEnv.length > 0) {
  console.error(`\n[Agent Config Error] Missing required environment variables: ${missingEnv.join(', ')}`);
  console.error('  Copy agent/.env.example to agent/.env and fill in the values.\n');
  process.exit(1);
}

module.exports = {
  backendUrl: process.env.BACKEND_URL,
  agentApiKey: process.env.AGENT_API_KEY,
  machineId: process.env.MACHINE_ID,
  hostname: os.hostname(),
  platform: os.platform(), // 'win32' | 'darwin' | 'linux'
  metricsIntervalMs: parseInt(process.env.METRICS_INTERVAL_MS, 10) || 5000,
  heartbeatIntervalMs: parseInt(process.env.HEARTBEAT_INTERVAL_MS, 10) || 15000,
  commandPollIntervalMs: parseInt(process.env.COMMAND_POLL_INTERVAL_MS, 10) || 3000,
  latencyEndpoint: process.env.LATENCY_ENDPOINT || '8.8.8.8',
  appLogPath: process.env.APP_LOG_PATH || './sample-app.log',
};
