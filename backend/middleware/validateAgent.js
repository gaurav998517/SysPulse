// AGENT_API_KEY is guaranteed to exist — validated at startup in server.js
const validateAgent = (req, res, next) => {
  const agentKey = req.headers['x-agent-key'];
  const expectedKey = process.env.AGENT_API_KEY;

  if (!agentKey || agentKey !== expectedKey) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized: invalid or missing agent API key',
    });
  }

  next();
};

module.exports = { validateAgent };
