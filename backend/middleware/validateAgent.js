const crypto = require('crypto');
const Machine = require('../models/Machine');

const hashApiKey = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');

const safeEqual = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

/**
 * Validate agent requests using machine-bound API keys when enrolled,
 * or the bootstrap AGENT_API_KEY for non-enrolled machines.
 * Prevents an agent from impersonating another enrolled machine.
 */
const validateAgent = async (req, res, next) => {
  const agentKey = req.headers['x-agent-key'];
  if (!agentKey) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized: missing agent API key',
    });
  }

  const machineId =
    req.body?.machineId ||
    req.query?.machineId ||
    req.headers['x-machine-id'] ||
    (Array.isArray(req.body?.logs) && req.body.logs[0]?.machineId) ||
    null;

  try {
    if (machineId) {
      const machine = await Machine.findOne({ machineId }).select('+apiKeyHash').lean();
      if (machine && machine.apiKeyHash) {
        // Machine has a machine-bound credential — MUST match its specific hash
        const incomingHash = hashApiKey(agentKey);
        if (!safeEqual(incomingHash, machine.apiKeyHash)) {
          return res.status(401).json({
            success: false,
            message: `Unauthorized: invalid machine-bound credential for '${machineId}'`,
          });
        }

        // Prevent cross-machine log spoofing inside batch payloads
        if (Array.isArray(req.body?.logs)) {
          const foreignLog = req.body.logs.find((l) => l && l.machineId && l.machineId !== machineId);
          if (foreignLog) {
            return res.status(403).json({
              success: false,
              message: `Forbidden: agent '${machineId}' cannot submit logs for '${foreignLog.machineId}'`,
            });
          }
        }

        req.authenticatedMachineId = machineId;
        return next();
      }
    }

    // Fallback to bootstrap AGENT_API_KEY for non-enrolled machines
    const expectedKey = process.env.AGENT_API_KEY;
    if (!expectedKey || !safeEqual(agentKey, expectedKey)) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized: invalid or missing agent API key',
      });
    }

    req.authenticatedMachineId = machineId;
    return next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Agent authentication error',
    });
  }
};

module.exports = { validateAgent, hashApiKey };
