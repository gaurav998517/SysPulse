const express = require('express');
const router = express.Router();
const {
  getAlerts,
  getAlertById,
  acknowledgeAlert,
  resolveAlert,
} = require('../controllers/alerts.controller');
const { protect, requireRole } = require('../middleware/auth');

router.get('/', protect, getAlerts);
router.get('/:id', protect, getAlertById);

// Admin-only acknowledge and resolve
router.patch('/:id/acknowledge', protect, requireRole('admin'), acknowledgeAlert);
router.patch('/:id/resolve', protect, requireRole('admin'), resolveAlert);

module.exports = router;
