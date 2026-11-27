const express = require('express');
const router = express.Router();
const {
  getMachines,
  getMachineStatus,
  postEnrollMachine,
  postRotateKey,
  deleteMachine,
} = require('../controllers/machine.controller');
const { protect, requireRole } = require('../middleware/auth');

router.get('/', protect, getMachines);
router.get('/status', protect, getMachineStatus);
router.post('/enroll', protect, requireRole('admin'), postEnrollMachine);
router.post('/:machineId/rotate-key', protect, requireRole('admin'), postRotateKey);
router.delete('/:machineId', protect, requireRole('admin'), deleteMachine);

module.exports = router;
