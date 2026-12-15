import { adjustableLogServices, logLevels } from '@rebroid/core/logging/log-level'
import { z } from 'zod'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type LogLevelSettings = OrchestratorApiSchemas['LogLevelDto']
type ServiceLogLevel = OrchestratorApiSchemas['ServiceLogLevelDto']

const logLevelSchema = z.enum(logLevels)

const serviceLogLevelSchema = z
  .object({ service: z.enum(adjustableLogServices), level: logLevelSchema })
  .strict() satisfies z.ZodType<ServiceLogLevel>

export const logLevelSettingsSchema = z
  .object({ startupLevel: logLevelSchema, services: z.array(serviceLogLevelSchema) })
  .strict() satisfies z.ZodType<LogLevelSettings>

/** One or more services' new levels, each service at most once. */
export const updateLogLevelsSchema = z
  .object({
    services: z
      .array(serviceLogLevelSchema)
      .min(1)
      .max(adjustableLogServices.length)
      .refine(levels => new Set(levels.map(({ service }) => service)).size === levels.length)
  })
  .strict()

/** The level the orchestrator reports for the web console. */
export const webLogLevel = (settings: LogLevelSettings) =>
  settings.services.find(({ service }) => service === 'web')?.level ?? settings.startupLevel
