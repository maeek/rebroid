import { z } from "zod";
import { named } from "./schema";

/** The answers that more than one domain gives a part of. */

/** Why a page that shows more than Docker has no engine data. */
export const engineUnavailableSchema = z
  .enum(["feature_unsupported", "container_engine_unavailable"])
  .meta({
    description: "Why the container engine was not read. Absent when it was.",
  });

export const egressGatewayStateSchema = z.enum([
  "connected",
  "reconnecting",
  "container-stopped",
  "tunnel-down",
  "setup-required",
  "failed",
]);

/** The egress gateway a device's internet traffic goes through, with the gateway's current state. */
export const egressRouteSchema = named("AndroidEgressRoute", {
  gatewayId: z.string(),
  gatewayName: z.string().meta({ example: "Netherlands VPN" }),
  state: egressGatewayStateSchema,
});
export type EgressRoute = z.output<typeof egressRouteSchema>;

export const networkPolicyResultSchema = named("AndroidNetworkPolicyResult", {
  status: z.enum(["applied", "skipped", "error"]),
  code: z.enum([
    "applied",
    "apply_failed",
    "container_ip_unavailable",
    "container_not_created",
    "agent_unavailable",
    "unsupported_host",
    "policy_disabled",
    "unknown",
  ]),
  message: z.string(),
  hint: z.string().nullable(),
});
export type NetworkPolicyResult = z.output<typeof networkPolicyResultSchema>;

/** A small picture of a machine's screen, for lists. */
export const screenPreviewSchema = named("ScreenPreviewDto", {
  webpBase64: z.base64().meta({ description: "A WebP, base64 encoded." }),
  width: z.int().positive(),
  height: z.int().positive(),
});
export type ScreenPreview = z.output<typeof screenPreviewSchema>;
