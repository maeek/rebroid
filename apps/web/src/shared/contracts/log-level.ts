import { logLevels } from '@rebroid/core/logging/log-level'
import { z } from 'zod'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type LogLevelSettings = OrchestratorApiSchemas['LogLevelDto']

const logLevelSchema = z.enum(logLevels)

export const logLevelSettingsSchema = z
  .object({ level: logLevelSchema, startupLevel: logLevelSchema })
  .strict() satisfies z.ZodType<LogLevelSettings>

export const updateLogLevelSchema = z.object({ level: logLevelSchema }).strict()
