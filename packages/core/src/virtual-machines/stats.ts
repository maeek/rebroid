import { z } from "zod";
import { request } from "../contracts/schema";
import { hostIdSchema } from "./common";
import { pulseLimits } from "./limits";

const pulseHost = {
  hostId: hostIdSchema,
  history: z.boolean().optional().meta({
    description:
      "Also send the stored points, for a chart with nothing drawn yet.",
  }),
};

export const pulsesRequestSchema = request("PulsesRequestDto", {
  machines: z
    .array(request("PulseMachineRefDto", { ...pulseHost, uuid: z.guid() }))
    .max(pulseLimits.maxMachines),
  hosts: z
    .array(request("PulseHostRefDto", pulseHost))
    .max(pulseLimits.maxHosts)
    .optional()
    .meta({
      description:
        "Hosts, for callers that see every machine; left out for others.",
    }),
});
export type PulsesRequest = z.output<typeof pulsesRequestSchema>;
