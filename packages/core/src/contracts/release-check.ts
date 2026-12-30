import { z } from "zod";
import { isoDateTimeField } from "./fields";
import { named } from "./schema";

/** Whether there is a newer release of Rebroid than the one that runs. */
export const releaseCheckSchema = named("ReleaseCheckDto", {
  currentVersion: z.string().meta({
    description:
      "The release that runs, or `dev` for one that was built from source.",
    example: "v1.0.0",
  }),
  latest: named("LatestReleaseDto", {
    version: z.string().meta({ example: "v1.1.0" }),
    url: z.string().meta({ description: "The page with its release notes." }),
    publishedAt: isoDateTimeField.nullable(),
  })
    .nullable()
    .meta({
      description:
        "The newest release that is not a pre-release, or null until it is known.",
    }),
  updateAvailable: z.boolean().meta({
    description:
      "Whether the newest release is newer than the one that runs. Always false for one that was built from source.",
  }),
  checkedAt: isoDateTimeField.nullable().meta({
    description: "When the newest release was last read.",
  }),
  failed: z.boolean().meta({
    description: "Whether the last check got no answer.",
  }),
});
export type ReleaseCheck = z.output<typeof releaseCheckSchema>;
