import { z } from "zod";
import { accountIdSchema } from "./accounts";
import { isoDateTimeField } from "./fields";
import { jobFacts, jobLimits, jobLineLevels, jobStates } from "./job-values";
import { named, openEnum } from "./schema";

/** What Rebroid does in the background, for administrators. */

const count = z.number().int().nonnegative();

export const jobSchema = named("JobDto", {
  id: z.string(),
  kind: z.string().meta({
    description:
      "The type of a maintenance task's action, or `docker_clean_up`, `image_pull`, `container_update`, `image_build`, `guest_tools_download` or `backup`.",
    example: "check_image_updates",
  }),
  state: openEnum(jobStates).meta({
    description:
      "`partly` went on past something that did not work, which its lines name.",
  }),
  subject: z.string().nullable().meta({
    description: "What it is about, such as an image or a container.",
  }),
  hostId: z.string().nullable(),
  hostName: z.string().nullable(),
  taskName: z.string().nullable().meta({
    description: "The maintenance task that started it.",
  }),
  startedByUserId: z.string().nullable().meta({
    description:
      "The account that started it. Null when Rebroid did, as on a schedule, or when nobody noted who.",
  }),
  done: count.nullable(),
  total: count.nullable().meta({
    description: "Null while nobody knows how much there is to do.",
  }),
  latest: z.string().nullable().meta({ description: "Its last line." }),
  facts: z.partialRecord(z.enum(jobFacts), count).meta({
    description: "What it counted.",
  }),
  error: z.string().nullable(),
  startedAt: isoDateTimeField,
  endedAt: isoDateTimeField.nullable(),
});
export type Job = z.output<typeof jobSchema>;

export const jobLineSchema = named("JobLineDto", {
  at: isoDateTimeField,
  level: openEnum(jobLineLevels),
  text: z.string(),
});
export type JobLine = z.output<typeof jobLineSchema>;

export const jobDetailsSchema = named("JobDetailsDto", {
  ...jobSchema.shape,
  lines: z.array(jobLineSchema),
  linesLeftOut: count.meta({
    description: `How many of the first lines were dropped, because a job keeps ${jobLimits.lines}.`,
  }),
});
export type JobDetails = z.output<typeof jobDetailsSchema>;

export const jobsSchema = named("JobsDto", {
  running: z.array(jobSchema),
  ended: z.array(jobSchema).meta({ description: "The latest first." }),
  hasMore: z.boolean(),
});
export type Jobs = z.output<typeof jobsSchema>;

export const jobsQuerySchema = z.strictObject({
  before: z.uuid().optional().meta({
    description: "The last job of the page before, to go on after it.",
  }),
});
export type JobsQuery = z.output<typeof jobsQuerySchema>;

/** The header in which web says which account starts a job. */
export const jobStarterHeader = "x-rebroid-started-by";
export const jobStarterSchema = accountIdSchema.optional().catch(undefined);
