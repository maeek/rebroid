import { z } from "zod";
import { isoDateTimeField } from "./fields";
import { named } from "./schema";
import { engineUnavailableSchema } from "./shared-answers";

/** What the host has, and what the containers use of it. */

const hostFields = {
  unavailable: engineUnavailableSchema.optional(),
  hostMemoryBytes: z.number().nullable(),
  hostCpuCores: z.number().nullable(),
};

export const systemResourceCapacitySchema = named(
  "SystemResourceCapacityDto",
  hostFields,
);
export type SystemResourceCapacity = z.output<
  typeof systemResourceCapacitySchema
>;

export const systemResourcesSchema = named("SystemResourcesDto", {
  ...hostFields,
  dockerRootAvailableBytes: z.number().nullable(),
  containersTotal: z.number(),
  containersRunning: z.number(),
  containersStopped: z.number(),
  managedContainersCpuUsagePercent: z.number(),
  managedContainersMemoryUsageBytes: z.number(),
  containerStatsCollectedAt: isoDateTimeField.nullable(),
  containerStatsSampled: z.number().meta({
    description:
      "Number of running containers represented in the usage totals.",
  }),
  containers: z.array(
    named("ManagedContainerUsageDto", {
      id: z.string(),
      name: z.string(),
      state: z.string(),
      status: z.string(),
    }),
  ),
});
export type SystemResources = z.output<typeof systemResourcesSchema>;
