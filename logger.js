export function log(level = 'info', message = '', ...args) {
  const fn = level === 'error'
    ? console.error
    : level === 'warn'
      ? console.warn
      : console.log;

  fn(message, ...args);
}
