import { z } from "zod";
import { named } from "./schema";

/** What the version of a host's agent means for the Rebroid it is connected to. */
export const agentCompatibilitySchema = named("HostAgentCompatibilityDto", {
  standing: z.enum(["current", "behind", "too-old", "newer"]).meta({
    description:
      "current: it can do everything this version asks for. behind: it cannot do some of it until it is updated. too-old: it is from before the agents this version is made for. newer: Rebroid is the one to update. Rebroid works with the agent in each case, as far as it can.",
  }),
  supportedFrom: z.string().meta({
    description: "The oldest agent this version of Rebroid is made for.",
    example: "v1.0.0",
  }),
  missing: z.array(z.string()).meta({
    description:
      "The operations that this version asks for and the agent does not have. An agent built from source may be `behind` without naming any.",
    example: ["engine.containers.restart"],
  }),
});
export type AgentCompatibility = z.output<typeof agentCompatibilitySchema>;
