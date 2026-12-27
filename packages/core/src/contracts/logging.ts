import { z } from "zod";
import { serviceNames } from "../capabilities/index";
import { adjustableLogServices, logLevels } from "../logging/log-level";
import { maxServiceLogTail } from "../logging/service-log-tail";
import { isoDateTimeField, queryInt } from "./fields";
import { named, request } from "./schema";
import { engineUnavailableSchema } from "./shared-answers";

/** The levels at which Rebroid's services log, and what they logged. */

const serviceLogLevelSchema = request("ServiceLogLevelDto", {
  service: z.enum(adjustableLogServices),
  level: z.enum(logLevels),
});

export const logLevelSettingsSchema = named("LogLevelDto", {
  startupLevel: z.enum(logLevels).meta({
    description:
      "The level from REBROID_LOG_LEVEL that services start with until a level is saved for them.",
  }),
  services: z.array(serviceLogLevelSchema).meta({
    description: "The level each adjustable service runs at now.",
  }),
});
export type LogLevelSettings = z.output<typeof logLevelSettingsSchema>;

export const updateLogLevelsSchema = request("UpdateLogLevelsDto", {
  services: z
    .array(serviceLogLevelSchema)
    .min(1)
    .max(adjustableLogServices.length)
    .refine(
      (levels) =>
        new Set(levels.map(({ service }) => service)).size === levels.length,
      { error: "Each service can be set once." },
    ),
});
export type UpdateLogLevels = z.output<typeof updateLogLevelsSchema>;

/**
 * The containers Rebroid's services write their logs in: `rebroid` holds the orchestrator, the web
 * console and the HTTPS entry point; the others hold one service each.
 */
const serviceLogComponentSchema = z.enum(["rebroid", ...serviceNames]);
export type ServiceLogComponent = z.output<typeof serviceLogComponentSchema>;

export const serviceLogsSchema = named("ServiceLogsDto", {
  unavailable: engineUnavailableSchema.optional(),
  collectedAt: isoDateTimeField,
  sources: z.array(
    named("ServiceLogSourceDto", {
      component: serviceLogComponentSchema,
      containerId: z.string(),
      containerName: z.string(),
      state: z.string().meta({
        description: "The Docker state, such as running or exited.",
      }),
      available: z.boolean().meta({
        description: "False when its logs could not be read.",
      }),
    }),
  ),
  entries: z
    .array(
      named("ServiceLogEntryDto", {
        containerId: z.string().meta({
          description: "The container that wrote the line.",
        }),
        stream: z.enum(["stdout", "stderr"]),
        timestamp: isoDateTimeField.nullable(),
        text: z.string(),
      }),
    )
    .meta({
      description: "The newest lines across the sources, oldest first.",
    }),
});
export type ServiceLogs = z.output<typeof serviceLogsSchema>;
export type ServiceLogSource = ServiceLogs["sources"][number];
export type ServiceLogEntry = ServiceLogs["entries"][number];

export const serviceLogsQuerySchema = z.strictObject({
  tail: queryInt(1, maxServiceLogTail).optional().meta({
    description: "The newest lines to read from each source and return.",
  }),
  sinceSeconds: queryInt(1, 30 * 24 * 60 * 60)
    .optional()
    .meta({
      description: "Only lines written in this many seconds, up to 30 days.",
    }),
});
export type ServiceLogsQuery = z.output<typeof serviceLogsQuerySchema>;
