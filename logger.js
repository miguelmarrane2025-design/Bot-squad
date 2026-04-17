const LEVELS = new Set(['debug', 'info', 'warn', 'error']);

function timestamp() {
  return new Date().toISOString();
}

function normalizeLevel(level) {
  return LEVELS.has(level) ? level : 'info';
}

function toConsoleArgs(scope, message, extra) {
  const base = `[${timestamp()}] [${scope}] ${message}`;
  return extra === undefined ? [base] : [base, extra];
}

export function log(level = 'info', message = '', extra) {
  const normalizedLevel = normalizeLevel(level);
  const method = normalizedLevel === 'debug' ? 'log' : normalizedLevel;
  console[method](...toConsoleArgs(normalizedLevel, message, extra));
}

export const logger = {
  debug(message, extra) {
    log('debug', message, extra);
  },
  info(message, extra) {
    log('info', message, extra);
  },
  warn(message, extra) {
    log('warn', message, extra);
  },
  error(message, extra) {
    log('error', message, extra);
  }
};

export default logger;
