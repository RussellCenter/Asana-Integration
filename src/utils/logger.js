/**
 * Purpose:
 *   Structured JSON logger for Cloud Run and Cloud Logging.
 *
 * Explanation:
 *   This utility emits JSON log lines with severity, message, timestamp, and any
 *   extra operational fields supplied by the caller. Cloud Run ingests stdout and
 *   stderr, and JSON logs make filtering by severity, correlationId, eventName,
 *   ruleId, and Asana task ID much easier. Stack traces are hidden in production.
 */

function serializeError(error) {
  if (!error) return undefined;
  return {
    name: error.name,
    message: error.message,
    code: error.code,
    statusCode: error.statusCode,
    stack: process.env.NODE_ENV === 'production' ? undefined : error.stack
  };
}

function write(level, message, fields = {}) {
  const log = {
    severity: level.toUpperCase(),
    message,
    time: new Date().toISOString(),
    ...fields
  };

  if (fields.error instanceof Error) {
    log.error = serializeError(fields.error);
  }

  // Cloud Run automatically ingests stdout/stderr as structured logs when JSON is emitted.
  const line = JSON.stringify(log);
  if (level === 'error' || level === 'warn') {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const logger = Object.freeze({
  debug: (message, fields) => write('debug', message, fields),
  info: (message, fields) => write('info', message, fields),
  warn: (message, fields) => write('warn', message, fields),
  error: (message, fields) => write('error', message, fields)
});
