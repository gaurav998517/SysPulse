require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });
const os = require('os');

module.exports = {
  backendUrl: process.env.BACKEND_URL || 'http://localhost:5000',
  agentApiKey: process.env.AGENT_API_KEY || 'syspulse_agent_secure_token_987654321',
  machineId: process.env.MACHINE_ID || `win-${os.hostname().toLowerCase()}`,
  hostname: os.hostname(),
  metricsIntervalMs: parseInt(process.env.METRICS_INTERVAL_MS, 10) || 5000,
  heartbeatIntervalMs: parseInt(process.env.HEARTBEAT_INTERVAL_MS, 10) || 15000,
  commandPollIntervalMs: parseInt(process.env.COMMAND_POLL_INTERVAL_MS, 10) || 3000,
  latencyEndpoint: process.env.LATENCY_ENDPOINT || '8.8.8.8',
  appLogPath: process.env.APP_LOG_PATH || './sample-app.log',
};
