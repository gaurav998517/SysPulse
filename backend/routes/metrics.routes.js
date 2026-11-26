const express = require('express');
const router = express.Router();
const { postMetric, getLatest, getHistory } = require('../controllers/metrics.controller');
const { protect } = require('../middleware/auth');
const { validateAgent } = require('../middleware/validateAgent');

// Agent ingestion endpoint
router.post('/', validateAgent, postMetric);

// Dashboard endpoints
router.get('/latest', protect, getLatest);
router.get('/history', protect, getHistory);

module.exports = router;
