const express = require('express');
const router = express.Router();
const {
  requestCommand,
  getCommands,
} = require('../controllers/commands.controller');
const { protect, requireRole } = require('../middleware/auth');

// Dashboard operations
router.post('/', protect, requireRole('admin'), requestCommand);
router.get('/', protect, getCommands);

module.exports = router;
