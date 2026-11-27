const os = require('os');
const config = require('./config');
const logger = require('./utils/logger');
const { getStaticSystemInfo } = require('./utils/systemInfo');
const { collectSystemMetrics } = require('./collectors/metrics');
const { collectNewApplicationLogs } = require('./collectors/applicationLogs');
const { collectWindowsEvents } = require('./collectors/windowsEvents');
const { collectMacOSLogs, startMacOSLogStream, stopMacOSLogStream } = require('./collectors/macosLogs');
const { sendMetrics, enqueueLogs, flushLogQueue } = require('./communication/sender');
const { sendHeartbeat, startHeartbeat, stopHeartbeat } = require('./communication/heartbeat');
const { startCommandPoller, stopCommandPoller } = require('./communication/commandPoller');

const platform = os.platform(); // 'win32' | 'darwin' | 'linux'

logger.info(`====================================================`);
logger.info(`  SysPulse Monitoring Agent v1.0.0 Starting...`);
logger.info(`  Monitored Node: ${config.hostname} (${config.machineId})`);
logger.info(`  Platform: ${platform}`);
logger.info(`  Backend Target: ${config.backendUrl}`);
logger.info(`====================================================`);

let metricsTimer = null;
let logFlushTimer = null;
let isCollecting = false;

// ─── Metrics collection loop ───────────────────────────────────────────────────
const runMetricsCycle = async () => {
  if (isCollecting) return; // Prevent overlapping async cycles
  isCollecting = true;

  try {
    const metrics = await collectSystemMetrics();
    logger.debug(
      `Metrics collected: CPU=${metrics.cpuUsage}% RAM=${metrics.ramUsage}% Disk=${metrics.diskUsage}%`
    );
    await sendMetrics(metrics);
  } catch (err) {
    logger.error(`Metrics collection cycle error: ${err.message}`);
  } finally {
    isCollecting = false;
  }
};

// ─── Log collection loop — platform-aware ─────────────────────────────────────
const runLogsCycle = async () => {
  try {
    // 1. Application logs (all platforms)
    const appLogs = collectNewApplicationLogs();
    if (appLogs.length > 0) {
      logger.info(`Collected ${appLogs.length} new application log entries.`);
      enqueueLogs(appLogs);
    }

    // 2. OS-specific system log collection
    if (platform === 'win32') {
      // Windows: query Event Log via PowerShell
      const winEvents = await collectWindowsEvents();
      if (winEvents.length > 0) {
        logger.info(`Collected ${winEvents.length} new Windows event entries.`);
        enqueueLogs(winEvents);
      }
    } else if (platform === 'darwin') {
      // macOS: query Unified Log via `log show`
      const macLogs = await collectMacOSLogs();
      if (macLogs.length > 0) {
        logger.info(`Collected ${macLogs.length} new macOS system log entries.`);
        enqueueLogs(macLogs);
      }
    }
    // Linux: application logs only (no system log collector implemented yet)

    // 3. Flush all queued logs to backend
    await flushLogQueue();
  } catch (err) {
    logger.error(`Log collection cycle error: ${err.message}`);
  }
};

// ─── Agent startup with backend availability check ────────────────────────────
const startAgent = async () => {
  try {
    const sys = await getStaticSystemInfo();
    logger.info(
      `System Hardware Detected: ${sys.cpuModel} (${sys.cores} cores), ` +
      `RAM: ${(sys.totalMemory / 1024 ** 3).toFixed(1)} GB, OS: ${sys.osName}`
    );

    // 1. Register & send initial heartbeat BEFORE first metric so backend has full machine identity
    await sendHeartbeat();
    startHeartbeat();

    // 2. Start macOS continuous log stream if on macOS
    if (platform === 'darwin') {
      startMacOSLogStream();
    }

    // 3. Start Command Poller (every 3s)
    startCommandPoller();

    // 3. Initial metrics collection
    await runMetricsCycle();
    metricsTimer = setInterval(runMetricsCycle, config.metricsIntervalMs);

    // 4. Log collection (every 5s)
    await runLogsCycle();
    logFlushTimer = setInterval(runLogsCycle, 5000);

    logger.info(`Agent active — monitoring every ${config.metricsIntervalMs / 1000}s.`);
  } catch (err) {
    logger.error(`Agent startup error: ${err.message}`);
    // Don't exit — retry after a brief delay so temporary backend unavailability
    // doesn't permanently kill the agent
    logger.info('Retrying agent startup in 10 seconds...');
    setTimeout(startAgent, 10000);
  }
};

// ─── Graceful termination ─────────────────────────────────────────────────────
const shutdown = () => {
  logger.info('Shutting down SysPulse monitoring agent...');
  if (metricsTimer) clearInterval(metricsTimer);
  if (logFlushTimer) clearInterval(logFlushTimer);
  stopMacOSLogStream();
  stopHeartbeat();
  stopCommandPoller();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

startAgent();
