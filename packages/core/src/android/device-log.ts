import { quoteDeviceArgument, type RunOnDevice } from "./device-command";

export const deviceLogLevels = [
  "verbose",
  "debug",
  "info",
  "warning",
  "error",
  "fatal",
] as const;
export type DeviceLogLevel = (typeof deviceLogLevels)[number];

export const deviceLogMaxLines = 2_000;
/** A week. Android seldom keeps more than hours of its log. */
export const deviceLogMaxMinutes = 7 * 24 * 60;
/** What a run keeps of one text. */
export const deviceLogMaxBytes = 256 * 1024;

export interface DeviceLogRequest {
  /** Empty for every app and Android itself. */
  packageName: string;
  /** The lowest level to read. */
  level: DeviceLogLevel;
  /** How many of the newest lines that match. */
  lines: number;
  /** 0 for as far back as Android keeps its log. */
  sinceMinutes: number;
}

export interface DeviceLog {
  /** The newest last. Null when Android could not read its log. */
  log: string | null;
  lineCount: number;
  /** False when Android knows no installed app with the name. Null when none was asked for. */
  packageFound: boolean | null;
  reason: string | null;
}

/** Apps get their user ids from here. Below it is Android itself, whose ids many processes share. */
const firstAppId = 10_000;
const idsPerDeviceUser = 100_000;

const packageUserIds = async (run: RunOnDevice, packageName: string) => {
  // Android takes the name as a part of names, so the answer can hold other packages.
  const { stdout } = await run(
    `pm list packages -U ${quoteDeviceArgument(packageName)}`,
  );
  return stdout.split(/\r?\n/).flatMap((line) => {
    const [, name, ids] =
      /^package:(\S+) uid:([\d,]+)$/.exec(line.trim()) ?? [];
    return name === packageName ? ids.split(",").map(Number) : [];
  });
};

/** The processes of a package that shares its user id with Android, also those that the log says are gone. */
const packageProcessIds = async (run: RunOnDevice, packageName: string) => {
  const name = packageName.replaceAll(".", "\\.");
  const mentions = quoteDeviceArgument(
    `Start proc [0-9]+:${name}[/:]|Process: ${name}, PID: [0-9]+`,
  );
  const { stdout } = await run(
    `pidof ${quoteDeviceArgument(packageName)}; logcat -d | grep -aoE ${mentions} | tail -n 50`,
  );
  const ids = stdout.split(/\r?\n/).flatMap((line) => {
    const mentioned = /^Start proc (\d+):|, PID: (\d+)$/.exec(line.trim());
    if (mentioned) return [mentioned[1] ?? mentioned[2]];
    return /^\d[\d ]*$/.test(line) ? line.trim().split(/ +/) : [];
  });
  return [...new Set(ids)];
};

/**
 * Lines of an app are those of its user id, so that a process that has ended since still shows, and those of Android
 * that name it, such as the one about its end.
 */
const packageFilter = async (run: RunOnDevice, packageName: string) => {
  const userIds = await packageUserIds(run, packageName);
  const appIds = userIds.filter((id) => id % idsPerDeviceUser >= firstAppId);
  // logcat writes short user names as names and the others as numbers.
  const users = appIds.flatMap((id) => [
    String(id),
    `u${Math.floor(id / idsPerDeviceUser)}_a${(id % idsPerDeviceUser) - firstAppId}`,
  ]);
  const processes =
    userIds.length > appIds.length
      ? await packageProcessIds(run, packageName)
      : [];
  const line = "^[0-9-]+ [0-9:.]+ +";
  const patterns = [
    // The whole name: com.example.app is not com.example.app.beta.
    `(^|[^A-Za-z0-9_.])${packageName.replaceAll(".", "\\.")}([^A-Za-z0-9_.]|\\.[^A-Za-z0-9_]|\\.?$)`,
    ...(users.length ? [`${line}(${users.join("|")}):`] : []),
    ...(processes.length ? [`${line}[^ ]+: *(${processes.join("|")}) `] : []),
  ];
  return {
    packageFound: userIds.length > 0,
    command: `grep -aE ${patterns.map((pattern) => `-e ${quoteDeviceArgument(pattern)}`).join(" ")}`,
  };
};

/** Reads the log of a device. The device filters it, because all of it can be many megabytes. */
export const readDeviceLog = async (
  run: RunOnDevice,
  { packageName, level, lines, sinceMinutes }: DeviceLogRequest,
): Promise<DeviceLog> => {
  const { packageFound, command: filter } = packageName
    ? await packageFilter(run, packageName)
    : // logcat puts a line of its own before each of its buffers.
      { packageFound: null, command: "grep -av '^--------- '" };
  // The time of the device counts, which can differ from that of its host.
  const since = sinceMinutes
    ? ` -T "$(($(date +%s) - ${sinceMinutes * 60})).0"`
    : "";
  const { stdout, stderr } = await run(
    `logcat -d -v threadtime -v uid${since} '*:${level.charAt(0).toUpperCase()}' | ${filter} | tail -n ${lines} | tail -c ${deviceLogMaxBytes}`,
  );
  const read = stdout.split(/\r?\n/).filter(Boolean);
  // The oldest line can have lost its start.
  if (new TextEncoder().encode(stdout).length >= deviceLogMaxBytes)
    read.shift();
  // The exit code is that of the last command, so only what logcat said tells.
  const complaint = stderr
    .split(/\r?\n/)
    .find((line) => line.trim() && !line.startsWith("WARNING:"));
  const reason = (!read.length && complaint?.trim().slice(0, 300)) || null;
  return {
    log: reason === null ? read.join("\n") : null,
    lineCount: read.length,
    packageFound,
    reason,
  };
};
