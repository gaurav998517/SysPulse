const config = require('./config');
const logger = require('./utils/logger');
const { getStaticSystemInfo } = require('./utils/systemInfo');
const { collectSystemMetrics } = require('./collectors/metrics');
const { collectNewApplicationLogs } = require('./collectors/applicationLogs');
const { collectWindowsEvents } = require('./collectors/windowsEvents');
const { sendMetrics, enqueueLogs, flushLogQueue } = require('./communication/sender');
const { startHeartbeat, stopHeartbeat } = require('./communication/heartbeat');
const { startCommandPoller, stopCommandPoller } = require('./communication/commandPoller');

logger.info(`====================================================`);
logger.info(`  SysPulse Monitoring Agent v1.0.0 Starting...`);
logger.info(`  Monitored Node: ${config.hostname} (${config.machineId})`);
logger.info(`  Backend Target: ${config.backendUrl}`);
logger.info(`====================================================`);

let metricsTimer = null;
let logFlushTimer = null;
let isCollecting = false;

// Metrics collection loop (every 5 seconds)
const runMetricsCycle = async () => {
  if (isCollecting) return;
  isCollecting = true;

  try {
    const metrics = await collectSystemMetrics();
    logger.debug(`Metrics collected: CPU=${metrics.cpuUsage}%, RAM=${metrics.ramUsage}%, Disk=${metrics.diskUsage}%`);
    await sendMetrics(metrics);
  } catch (err) {
    logger.error(`Metrics collection cycle error: ${err.message}`);
  } finally {
    isCollecting = false;
  }
};

// Log collection cycle (application logs & Windows events)
const runLogsCycle = async () => {
  try {
    // 1. Application logs
    const appLogs = collectNewApplicationLogs();
    if (appLogs.length > 0) {
      logger.info(`Collected ${appLogs.length} new application log entries.`);
      enqueueLogs(appLogs);
    }

    // 2. Windows events
    const winEvents = await collectWindowsEvents();
    if (winEvents.length > 0) {
      logger.info(`Collected ${winEvents.length} new Windows event entries.`);
      enqueueLogs(winEvents);
    }

    // Flush batch to backend
    await flushLogQueue();
  } catch (err) {
    logger.error(`Log collection cycle error: ${err.message}`);
  }
};

const startAgent = async () => {
  try {
    const sys = await getStaticSystemInfo();
    logger.info(`System Hardware Detected: ${sys.cpuModel} (${sys.cores} cores), RAM: ${(sys.totalMemory / (1024 ** 3)).toFixed(1)} GB`);

    // 1. Start Heartbeat Service (every 15s)
    startHeartbeat();

    // 2. Start Command Poller (every 3s)
    startCommandPoller();

    // 3. Initial metrics collection
    await runMetricsCycle();
    metricsTimer = setInterval(runMetricsCycle, config.metricsIntervalMs);

    // 4. Log collection (every 5s)
    await runLogsCycle();
    logFlushTimer = setInterval(runLogsCycle, 5000);

    logger.info(`Agent active and monitoring every ${config.metricsIntervalMs / 1000}s.`);
  } catch (err) {
    logger.error(`Fatal agent startup error: ${err.message}`);
    process.exit(1);
  }
};

// Graceful termination handling
const shutdown = () => {
  logger.info('Shutting down SysPulse monitoring agent...');
  if (metricsTimer) clearInterval(metricsTimer);
  if (logFlushTimer) clearInterval(logFlushTimer);
  stopHeartbeat();
  stopCommandPoller();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

startAgent();
