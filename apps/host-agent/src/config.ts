import { metricRetentionDays } from "@rebroid/core/contracts/metric-values";
import { parseLogLevel } from "@rebroid/core/logging/log-level";
import {
  consoleSocketDirsOf,
  defaultConsoleSocketDir,
  defaultConsoleVideo,
  isConsoleSocketDirList,
  isConsoleVideo,
} from "@rebroid/libvirt-adapter/contracts";
import { z } from "zod";

const environmentSchema = z.object({
  // The characters the orchestrator accepts in an agent's version.
  REBROID_VERSION: z
    .string()
    .regex(/^[0-9A-Za-z.+-]{1,64}$/)
    .default("dev"),
  REBROID_AGENT_TOKEN: z.string().optional(),
  REBROID_AGENT_STATE_DIR: z.string().min(1).default("/var/lib/rebroid-agent"),
  LIBVIRT_SOCKET_DIR: z.string().min(1).default("/var/run/libvirt"),
  LIBVIRT_CONSOLE_SOCKET_DIRS: z
    .string()
    .min(1)
    .default(defaultConsoleSocketDir)
    .refine(isConsoleSocketDirList, "must be absolute directories, not /"),
  VM_CONSOLE_VIDEO: z
    .string()
    .trim()
    .transform((value) => value || defaultConsoleVideo)
    .refine(
      isConsoleVideo,
      "must be auto, software, off or a device such as /dev/dri/renderD128",
    )
    .default(defaultConsoleVideo),
  DOCKER_SOCKET_PATH: z.string().min(1).default("/var/run/docker.sock"),
  // Shared with the firewall service beside the agent.
  REBROID_FIREWALL_DIR: z.string().min(1).default("/run/rebroid-firewall"),
  METRICS_RETENTION_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(metricRetentionDays.max)
    .default(metricRetentionDays.default),
  REBROID_LOG_LEVEL: z.string().optional(),
});

export const hostAgentConfig = (env: NodeJS.ProcessEnv = process.env) => {
  const values = environmentSchema.parse(env);
  return {
    version: values.REBROID_VERSION,
    token: values.REBROID_AGENT_TOKEN?.trim() || undefined,
    stateDir: values.REBROID_AGENT_STATE_DIR,
    socketDir: values.LIBVIRT_SOCKET_DIR,
    consoleSocketDirs: consoleSocketDirsOf(values.LIBVIRT_CONSOLE_SOCKET_DIRS),
    consoleVideo: values.VM_CONSOLE_VIDEO,
    dockerSocketPath: values.DOCKER_SOCKET_PATH,
    firewallDir: values.REBROID_FIREWALL_DIR,
    metricsRetentionDays: values.METRICS_RETENTION_DAYS,
    logLevel: parseLogLevel(values.REBROID_LOG_LEVEL),
  };
};
