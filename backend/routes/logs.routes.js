const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { postLogsBatch, getLogs } = require('../controllers/logs.controller');
const { protect } = require('../middleware/auth');
const { validateAgent } = require('../middleware/validateAgent');

// Rate limit: allow up to 60 log batch pushes per minute per agent IP
// (agent typically sends 1 batch per 30s = 2/min, so 30x headroom)
const agentLogsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many log batch submissions. Slow down.' },
});

// Agent batch ingestion endpoint
router.post('/batch', agentLogsLimiter, validateAgent, postLogsBatch);

// Dashboard logs query endpoint
router.get('/', protect, getLogs);

module.exports = router;
