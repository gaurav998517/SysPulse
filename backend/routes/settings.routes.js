const express = require('express');
const router = express.Router();
const { getThresholdSettings, updateThresholdSettings } = require('../controllers/settings.controller');
const { protect, requireRole } = require('../middleware/auth');

router.get('/thresholds', protect, getThresholdSettings);
router.put('/thresholds', protect, requireRole('admin'), updateThresholdSettings);

module.exports = router;
