// The log line format every process in the app container shares: one
// Pino-shaped JSON object per line, with `level`, `time`, `service` and `msg`.
// The supervisor uses this to tag the output of the roles it starts.

// Pino's numeric levels.
export const levels = { debug: 20, info: 30, warn: 40, error: 50, fatal: 60 };
// nginx's error log severities, from `2026/12/14 18:33:14 [warn] 23#23: ...`.
const nginxLevel = /^\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d \[(\w+)\]/;
const nginxLevels = {
  debug: levels.debug,
  info: levels.info,
  notice: levels.info,
  warn: levels.warn,
  error: levels.error,
  crit: levels.fatal,
  alert: levels.fatal,
  emerg: levels.fatal,
};

/** A Pino-shaped JSON line. */
export const record = (level, service, msg) =>
  JSON.stringify({ level, time: Date.now(), service, msg });

/** One line of a child's output as a JSON line that names its service. */
export const tagLine = (line, service, stream) => {
  if (line.startsWith('{')) {
    try {
      const entry = JSON.parse(line);
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        return typeof entry.service === 'string'
          ? line
          : JSON.stringify({ ...entry, service });
      }
    } catch {
      // Not JSON after all; wrapped below.
    }
  }
  const nginx = nginxLevel.exec(line)?.[1];
  const level =
    nginxLevels[nginx] ?? (stream === 'stderr' ? levels.warn : levels.info);
  return record(level, service, line);
};
