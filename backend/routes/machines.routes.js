const express = require('express');
const router = express.Router();
const { getMachines, getMachineStatus, deleteMachine } = require('../controllers/machine.controller');
const { protect, requireRole } = require('../middleware/auth');

router.get('/', protect, getMachines);
router.get('/status', protect, getMachineStatus);
router.delete('/:machineId', protect, requireRole('admin'), deleteMachine);

module.exports = router;
