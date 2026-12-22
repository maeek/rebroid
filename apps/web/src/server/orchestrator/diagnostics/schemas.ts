import { z } from 'zod'
import { contractObject, jsonObject } from '../response-schema'
import type {
  DisplaySidecarSession,
  DockerMetricsSnapshot,
  OrchestratorHealth,
  ServiceHealth
} from '@/shared/contracts/diagnostics'
import type { SystemResourceCapacity, SystemResources } from '@/shared/contracts/system-resources'

/** Why the container engine was not read. Absent when it was. */
export const engineUnavailableSchema = z.enum(['feature_unsupported', 'container_engine_unavailable']).optional()

export const serviceHealthSchema = contractObject<ServiceHealth>()({
  ok: z.boolean(),
  status: z.enum(['healthy', 'unhealthy', 'offline', 'disabled']),
  message: z.string(),
  details: jsonObject.optional()
})

export const orchestratorHealthSchema = contractObject<OrchestratorHealth>()({
  ok: z.boolean(),
  docker: z.boolean(),
  runtime: z.boolean(),
  display: z.boolean(),
  firewall: z.boolean(),
  ocr: z.boolean(),
  services: jsonObject
})

export const displaySidecarSessionSchema = contractObject<DisplaySidecarSession>()({
  id: z.string(),
  applicationId: z.string().nullable(),
  ownerUserId: z.string().nullable(),
  status: z.enum(['created', 'active', 'released', 'expired']),
  createdAt: z.string(),
  lastActivityAt: z.string(),
  expiresAt: z.string(),
  capabilities: z.array(z.string()),
  provider: z.literal('external').optional(),
  deviceName: z.string().nullable().optional()
})

export const dockerMetricsSnapshotSchema = contractObject<DockerMetricsSnapshot>()({
  collectedAt: z.string(),
  transport: z.string(),
  socketPath: z.string().nullable(),
  limits: jsonObject,
  totals: jsonObject,
  inFlight: jsonObject,
  queued: jsonObject,
  operations: z.array(jsonObject),
  events: z.array(jsonObject)
})

export const systemResourcesSchema = contractObject<SystemResources>()({
  unavailable: engineUnavailableSchema,
  hostMemoryBytes: z.number().nullable(),
  hostCpuCores: z.number().nullable(),
  dockerRootAvailableBytes: z.number().nullable(),
  containersTotal: z.number(),
  containersRunning: z.number(),
  containersStopped: z.number(),
  managedContainersCpuUsagePercent: z.number(),
  managedContainersMemoryUsageBytes: z.number(),
  containerStatsCollectedAt: z.string().nullable(),
  containerStatsSampled: z.number().optional(),
  containers: z.array(jsonObject)
})

export const systemResourceCapacitySchema = contractObject<SystemResourceCapacity>()({
  unavailable: engineUnavailableSchema,
  hostMemoryBytes: z.number().nullable(),
  hostCpuCores: z.number().nullable()
})
