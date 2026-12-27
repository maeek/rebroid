import type { LogLevelSettings } from '@rebroid/core/contracts/logging'

export type { LogLevelSettings } from '@rebroid/core/contracts/logging'

/** The level the orchestrator reports for the web console. */
export const webLogLevel = (settings: LogLevelSettings) =>
  settings.services.find(({ service }) => service === 'web')?.level ?? settings.startupLevel
