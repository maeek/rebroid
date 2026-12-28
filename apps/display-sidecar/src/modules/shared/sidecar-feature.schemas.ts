import { named } from "@rebroid/core/contracts/schema";
import { logLevels } from "@rebroid/core/logging/log-level";
import { z } from "zod";
import { displayFeatureKeys } from "./sidecar-feature.service";

/** Documents the snapshot. `SidecarFeatureService` checks one that is sent. */
export const displayFeatureSnapshotSchema = named("DisplayFeatureSnapshotDto", {
  revision: z.number().min(0),
  features: z.array(
    named("DisplayFeatureStateDto", {
      key: z.enum(displayFeatureKeys),
      effective: z.boolean(),
    }),
  ),
  tcpPolicy: named("ExternalTcpPolicyDto", {
    revision: z.number().min(1),
    endpoints: z.array(z.string()).meta({
      description: "IPv4 CIDR ranges and individual IPv4 address:port entries.",
    }),
  }).optional(),
  logLevel: z.enum(logLevels).optional(),
});
