const validateAgent = (req, res, next) => {
  const agentKey = req.headers['x-agent-key'];
  const expectedKey = process.env.AGENT_API_KEY || 'syspulse_agent_secure_token_987654321';

  if (!agentKey || agentKey !== expectedKey) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized: Invalid or missing Agent API Key',
    });
  }

  next();
};

module.exports = { validateAgent };
