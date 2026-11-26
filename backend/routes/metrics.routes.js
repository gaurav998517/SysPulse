const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { postMetric, getLatest, getHistory } = require('../controllers/metrics.controller');
const { protect } = require('../middleware/auth');
const { validateAgent } = require('../middleware/validateAgent');

// Rate limit: allow up to 120 metric pushes per minute per agent IP
// (agent typically sends 1 per 5s = 12/min, so 10x headroom)
const agentMetricsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many metric submissions. Slow down.' },
});

// Agent ingestion endpoint
router.post('/', agentMetricsLimiter, validateAgent, postMetric);

// Dashboard endpoints
router.get('/latest', protect, getLatest);
router.get('/history', protect, getHistory);

module.exports = router;
