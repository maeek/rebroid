import { readFileSync } from "node:fs";
import { parseLogLevel } from "@rebroid/core/logging/log-level";
import { parseWorkspaceSubnets } from "@rebroid/core/relay/targets";
import { z } from "zod";

const environmentSchema = z.object({
  REBROID_VERSION: z.string().min(1).default("dev"),
  REBROID_LOG_LEVEL: z.string().optional(),
  STREAM_RELAY_SOCKET: z
    .string()
    .min(1)
    .default("/run/rebroid-stream/relay.sock"),
  STREAM_RELAY_SHARED_SECRET: z.string().optional(),
  STREAM_RELAY_SHARED_SECRET_FILE: z
    .string()
    .min(1)
    .default("/app/secrets/rebroid-shared-secret"),
  WORKSPACE_SUBNETS: z
    .string()
    .default("10.213.0.0/16")
    .transform((value, context) => {
      const subnets = parseWorkspaceSubnets(value);
      if (subnets) return subnets;
      context.addIssue("must be private IPv4 ranges from /16 to /24");
      return z.NEVER;
    }),
});

export function createStreamRelayConfig(env: NodeJS.ProcessEnv = process.env) {
  const environment = environmentSchema.parse(env);
  let secret = environment.STREAM_RELAY_SHARED_SECRET?.trim() ?? "";

  return {
    version: environment.REBROID_VERSION,
    logLevel: parseLogLevel(environment.REBROID_LOG_LEVEL),
    socketPath: environment.STREAM_RELAY_SOCKET,
    workspaceSubnets: environment.WORKSPACE_SUBNETS,
    getSecret() {
      if (secret) return secret;
      try {
        secret = readFileSync(
          environment.STREAM_RELAY_SHARED_SECRET_FILE,
          "utf8",
        ).trim();
      } catch {
        // The orchestrator can create the shared secret after the relay starts.
      }
      return secret;
    },
  };
}
