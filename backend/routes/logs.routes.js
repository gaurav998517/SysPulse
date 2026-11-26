const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const {
  postLogsBatch,
  getLogs,
  runDiagnosticLogTest,
  getPipelineStatus,
} = require('../controllers/logs.controller');
const { protect, requireRole } = require('../middleware/auth');
const { validateAgent } = require('../middleware/validateAgent');

// Rate limit: allow up to 60 log batch pushes per minute per agent IP
const agentLogsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many log batch submissions. Slow down.' },
});

// Agent batch ingestion endpoint
router.post('/batch', agentLogsLimiter, validateAgent, postLogsBatch);

// Dashboard endpoints
router.get('/', protect, getLogs);
router.get('/pipeline-status', protect, getPipelineStatus);
router.post('/diagnostic-test', protect, requireRole('admin'), runDiagnosticLogTest);

module.exports = router;
