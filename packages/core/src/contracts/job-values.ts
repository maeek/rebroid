/** How a job is, or how it ended. `partly`: it went on past something that did not work. */
export const jobStates = [
  "running",
  "succeeded",
  "partly",
  "failed",
  "cancelled",
] as const;
export type JobState = (typeof jobStates)[number];

export const jobLineLevels = ["info", "success", "warning", "error"] as const;
export type JobLineLevel = (typeof jobLineLevels)[number];

/** Jobs that are not the action of a maintenance task. Those have the type of their action as their kind. */
export const jobKinds = [
  "docker_clean_up",
  "image_pull",
  "container_update",
  "image_build",
  "guest_tools_download",
  "backup",
] as const;

/** What a job counts, for the one sentence that says what came of it. */
export const jobFacts = [
  "checked",
  "available",
  "failed",
  "removed",
  "kept",
] as const;
export type JobFact = (typeof jobFacts)[number];

export const jobLimits = {
  /** How many finished jobs one page of the list has. */
  page: 50,
  historyDays: 30,
  history: 1_000,
  lines: 500,
  lineLength: 500,
} as const;
