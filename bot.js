function timestamp() {
  return new Date().toISOString();
}

function log(level, message, extra = null) {
  const base = `[${timestamp()}] [bootstrap] [${level}] ${message}`;
  if (extra) {
    console[level === 'error' ? 'error' : 'log'](base, extra);
    return;
  }
  console[level === 'error' ? 'error' : 'log'](base);
}

process.on('uncaughtException', err => {
  log('error', 'Uncaught exception during bootstrap.', err);
  process.exitCode = 1;
});

process.on('unhandledRejection', reason => {
  log('error', 'Unhandled rejection during bootstrap.', reason);
  process.exitCode = 1;
});

export async function start() {
  try {
    await import('dotenv/config');
    log('info', '.env support loaded.');
  } catch {
    log('info', '.env support not loaded. Continuing without dotenv.');
  }

  log('info', 'Bot Squad bootstrap initialized.');
  log('info', 'Core modules are not wired in this stage yet. Bootstrap is ready for the next repair steps.');
}

const entrypoint = import.meta.url === `file://${process.argv[1]}`;

if (entrypoint) {
  start().catch(err => {
    log('error', 'Bootstrap failed to start.', err);
    process.exitCode = 1;
  });
}
