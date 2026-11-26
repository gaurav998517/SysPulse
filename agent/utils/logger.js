const formatMessage = (level, message, meta = '') => {
  const ts = new Date().toISOString();
  const metaStr = meta ? ` | ${JSON.stringify(meta)}` : '';
  return `[${ts}] [AGENT-${level}] ${message}${metaStr}`;
};

const logger = {
  info: (msg, meta) => console.log(formatMessage('INFO', msg, meta)),
  warn: (msg, meta) => console.warn(formatMessage('WARN', msg, meta)),
  error: (msg, meta) => console.error(formatMessage('ERROR', msg, meta)),
  debug: (msg, meta) => {
    if (process.env.DEBUG === 'true') {
      console.log(formatMessage('DEBUG', msg, meta));
    }
  },
};

module.exports = logger;
