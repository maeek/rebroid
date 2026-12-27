import { z } from "zod";
import { displaySessionStatuses } from "../android/display-session-status";
import { accountIdsSchema } from "./accounts";
import { isoDateTimeField } from "./fields";
import { named, request } from "./schema";

/** What Rebroid reports about its own services, its display sessions and its use of the container engine. */

export const serviceHealthSchema = named("ServiceHealthDto", {
  ok: z.boolean(),
  status: z.enum(["healthy", "unhealthy", "offline", "disabled"]),
  message: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
});
export type ServiceHealth = z.output<typeof serviceHealthSchema>;

/**
 * The built-in services are fixed. Optional backends add their entries under
 * their own key while their feature is on: a map of entry id to health, such
 * as one entry per host.
 */
const servicesSchema = z
  .object({
    orchestrator: serviceHealthSchema,
    docker: serviceHealthSchema,
    runtime: serviceHealthSchema,
    display: serviceHealthSchema,
    firewall: serviceHealthSchema,
    ocr: serviceHealthSchema,
  })
  .catchall(
    z.union([serviceHealthSchema, z.record(z.string(), serviceHealthSchema)]),
  )
  .meta({ id: "OrchestratorDiagnosticsServicesDto" });
export type OrchestratorDiagnosticsServices = z.output<typeof servicesSchema>;

export const orchestratorDiagnosticsSchema = named(
  "OrchestratorDiagnosticsDto",
  {
    ok: z.boolean(),
    docker: z.boolean(),
    runtime: z.boolean(),
    display: z.boolean(),
    firewall: z.boolean(),
    ocr: z.boolean(),
    services: servicesSchema,
  },
);
export type OrchestratorDiagnostics = z.output<
  typeof orchestratorDiagnosticsSchema
>;

// Display sessions of managed devices

export const displaySessionSchema = named("DockerSidecarAdminSessionDto", {
  id: z.string(),
  applicationId: z.string().nullable(),
  ownerUserId: z.string().nullable(),
  status: z.enum(displaySessionStatuses),
  createdAt: isoDateTimeField,
  lastActivityAt: isoDateTimeField,
  expiresAt: isoDateTimeField,
  capabilities: z.array(z.string()),
});
export type DisplaySession = z.output<typeof displaySessionSchema>;

export const revokeDisplaySessionsSchema = request(
  "RevokeDockerSidecarSessionsDto",
  { ownerUserIds: accountIdsSchema },
);
export type RevokeDisplaySessions = z.output<
  typeof revokeDisplaySessionsSchema
>;

export const displaySessionRevocationSchema = named(
  "DockerSidecarSessionRevocationDto",
  { released: z.number().min(0) },
);

// The container engine

const operationClass = z.enum(["read", "mutation", "long"]);
const operationTotals = {
  success: z.number(),
  errors: z.number(),
  timeouts: z.number(),
  retries: z.number(),
  slow: z.number(),
};
const classCounts = named("DockerMetricsClassCountsDto", {
  read: z.number(),
  mutation: z.number(),
  long: z.number(),
});

export const dockerMetricsSnapshotSchema = named("DockerMetricsSnapshotDto", {
  collectedAt: isoDateTimeField,
  transport: z.string(),
  socketPath: z.string().nullable(),
  limits: named("DockerMetricsLimitsDto", {
    maxConcurrentReads: z.number(),
    maxConcurrentLongOperations: z.number(),
    slowRequestWarningMs: z.number(),
    longOperationTimeoutMs: z.number(),
    remoteRequestTimeoutMs: z.number(),
  }),
  totals: named("DockerMetricsTotalsDto", operationTotals),
  inFlight: classCounts,
  queued: classCounts,
  operations: z.array(
    named("DockerMetricsOperationDto", {
      class: operationClass,
      operation: z.string(),
      ...operationTotals,
      totalDurationMs: z.number(),
      maxDurationMs: z.number(),
      averageDurationMs: z.number(),
    }),
  ),
  events: z.array(
    named("DockerMetricsEventDto", {
      timestamp: isoDateTimeField,
      class: operationClass,
      operation: z.string(),
      outcome: z.enum(["error", "timeout", "slow"]),
      durationMs: z.number(),
      error: z.string().nullable(),
    }),
  ),
});
export type DockerMetricsSnapshot = z.output<
  typeof dockerMetricsSnapshotSchema
>;
