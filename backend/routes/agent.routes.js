const express = require('express');
const router = express.Router();
const { postHeartbeat } = require('../controllers/machine.controller');
const { getPendingCommands, postCommandResult } = require('../controllers/commands.controller');
const { validateAgent } = require('../middleware/validateAgent');

// All agent routes require the x-agent-key header
router.use(validateAgent);

router.post('/heartbeat', postHeartbeat);
router.get('/commands/pending', getPendingCommands);
router.patch('/commands/:id/result', postCommandResult);

module.exports = router;
