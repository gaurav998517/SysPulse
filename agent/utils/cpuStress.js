const logger = require('./logger');

let isStressRunning = false;
let stressIntervals = [];
let stressTimeout = null;

const startCpuStress = (durationSec = 15, intensity = 4) => {
  if (isStressRunning) {
    return {
      status: 'ALREADY_RUNNING',
      message: 'A CPU test is already actively executing.',
    };
  }

  isStressRunning = true;
  stressIntervals = [];
  const safeDuration = Math.min(Math.max(durationSec, 5), 60); // Cap between 5s and 60s
  const workersCount = Math.min(Math.max(intensity, 1), 8);

  logger.info(`Starting controlled CPU workload (${safeDuration}s, ${workersCount} active loops)...`);

  for (let i = 0; i < workersCount; i++) {
    const interval = setInterval(() => {
      const start = Date.now();
      // Spin for 80ms, sleep 20ms to allow event loop breathing
      while (Date.now() - start < 80) {
        Math.sqrt(Math.random() * 1000000);
      }
    }, 100);
    stressIntervals.push(interval);
  }

  // Automatic bounded timeout
  stressTimeout = setTimeout(() => {
    stopCpuStress('Duration limit reached');
  }, safeDuration * 1000);

  return {
    status: 'STARTED',
    durationSeconds: safeDuration,
    workers: workersCount,
    message: `Controlled CPU stress started for ${safeDuration} seconds.`,
  };
};

const stopCpuStress = (reason = 'Manually stopped') => {
  if (!isStressRunning) {
    return {
      status: 'NOT_RUNNING',
      message: 'No CPU stress test is currently running.',
    };
  }

  for (const interval of stressIntervals) {
    clearInterval(interval);
  }
  stressIntervals = [];

  if (stressTimeout) {
    clearTimeout(stressTimeout);
    stressTimeout = null;
  }

  isStressRunning = false;
  logger.info(`CPU workload stopped: ${reason}`);

  return {
    status: 'STOPPED',
    reason,
    message: `CPU stress test stopped (${reason}).`,
  };
};

const getCpuStressStatus = () => ({
  isRunning: isStressRunning,
  activeWorkers: stressIntervals.length,
});

module.exports = {
  startCpuStress,
  stopCpuStress,
  getCpuStressStatus,
};
