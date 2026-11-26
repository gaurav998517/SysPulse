const express = require('express');
const router = express.Router();
const { postLogsBatch, getLogs } = require('../controllers/logs.controller');
const { protect } = require('../middleware/auth');
const { validateAgent } = require('../middleware/validateAgent');

// Agent batch ingestion endpoint
router.post('/batch', validateAgent, postLogsBatch);

// Dashboard logs query endpoint
router.get('/', protect, getLogs);

module.exports = router;
