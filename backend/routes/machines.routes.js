const express = require('express');
const router = express.Router();
const { getMachines, getMachineStatus } = require('../controllers/machine.controller');
const { protect } = require('../middleware/auth');

router.get('/', protect, getMachines);
router.get('/status', protect, getMachineStatus);

module.exports = router;
