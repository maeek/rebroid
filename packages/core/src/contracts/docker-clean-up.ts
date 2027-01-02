import { z } from "zod";
import { imageCleanUpScopes, maxCleanUpDays } from "./docker-values";
import { isoDateTimeField } from "./fields";
import { answerSide, named, request, requestSide, type Side } from "./schema";

/** What a clean-up of Docker removes on every host alike, and what it would remove on one of them now. */

const settingsShape = (side: Side) => {
  const include = z.boolean().meta({
    description:
      "Whether a full clean-up takes them. A task for this kind alone takes them either way.",
  });
  const days = side.int(0, maxCleanUpDays);
  return {
    containers: side.object("DockerCleanUpContainersDto", {
      include,
      days: days.meta({
        description: "How many days ago they stopped at the latest.",
      }),
    }),
    networks: side.object("DockerCleanUpNetworksDto", {
      include,
      days: days.meta({
        description: "How many days ago they were created at the latest.",
      }),
    }),
    images: side.object("DockerCleanUpImagesDto", {
      include,
      scope: z.enum(imageCleanUpScopes).meta({
        description:
          "`untagged` takes images whose name went to a newer one, `all` every image that no container and no machine of Rebroid needs.",
      }),
      days: days.meta({
        description:
          "How many days ago they were pulled, built or tagged at the latest.",
      }),
    }),
    volumes: side.object("DockerCleanUpVolumesDto", { include }),
    buildCache: side.object("DockerCleanUpBuildCacheDto", {
      include,
      days: days.meta({
        description: "How many days ago a build used it at the latest.",
      }),
    }),
  };
};

export const dockerCleanUpSettingsSchema = named(
  "DockerCleanUpSettingsDto",
  settingsShape(answerSide),
);
export type DockerCleanUpSettings = z.output<
  typeof dockerCleanUpSettingsSchema
>;

export const updateDockerCleanUpSettingsSchema = request(
  "UpdateDockerCleanUpSettingsDto",
  settingsShape(requestSide),
);

export const dockerCleanUpItemSchema = named("DockerCleanUpItemDto", {
  id: z.string(),
  name: z.string().nullable().meta({
    description: "Null for an image that never had one.",
  }),
  since: isoDateTimeField.nullable().meta({
    description:
      "When a container stopped, a network was created, or an image was last pulled, built or tagged.",
  }),
  sizeBytes: z.number().nonnegative().nullable().meta({
    description:
      "Only for images, with the layers that other images may share with it.",
  }),
});
export type DockerCleanUpItem = z.output<typeof dockerCleanUpItemSchema>;

export const dockerCleanUpPreviewSchema = named("DockerCleanUpPreviewDto", {
  containers: z.array(dockerCleanUpItemSchema),
  networks: z.array(dockerCleanUpItemSchema),
  images: z.array(dockerCleanUpItemSchema),
  volumes: z.array(dockerCleanUpItemSchema),
  buildCache: named("DockerCleanUpCacheDto", {
    count: z.number(),
    sizeBytes: z.number().nonnegative(),
  })
    .nullable()
    .meta({
      description:
        "Null when a clean-up leaves it out, when the engine has none, as Podman, and when the agent of the host is too old to tell.",
    }),
});
export type DockerCleanUpPreview = z.output<typeof dockerCleanUpPreviewSchema>;

const chosen = z.array(z.string().min(1).max(300)).max(5_000);

/** What a person saw and confirmed. Anything else stays, also when it became unused since. */
export const runDockerCleanUpSchema = request("RunDockerCleanUpDto", {
  containers: chosen,
  networks: chosen,
  images: chosen,
  volumes: chosen,
  buildCache: z.boolean(),
});
export type RunDockerCleanUp = z.output<typeof runDockerCleanUpSchema>;

/** The last clean-up of a host that a person started, which goes on without the page that started it. */
export const dockerCleanUpRunSchema = named("DockerCleanUpRunDto", {
  state: z.enum(["idle", "running", "finished", "failed"]),
  chosen: z.number().meta({
    description:
      "How many things were confirmed. The build cache counts as one.",
  }),
  removed: named("DockerCleanUpRemovedDto", {
    containers: z.number(),
    networks: z.number(),
    images: z.number(),
    volumes: z.number(),
    buildCacheBytes: z.number().nonnegative().nullable().meta({
      description: "Null while it was not cleaned.",
    }),
  }),
  finishedAt: isoDateTimeField.nullable(),
});
export type DockerCleanUpRun = z.output<typeof dockerCleanUpRunSchema>;
