import { z } from "zod";
import { named } from "../contracts/schema";
import { hostReadStatusSchema } from "./common";
import { consoleAutomationSchema } from "./console";
import { machineSummarySchema } from "./machines";

const machineRef = { hostId: z.string(), uuid: z.string() };

/**
 * One change of the caller's inventory: the `event` of the live stream's
 * frames. Only the document and the types come from it. A browser does not
 * check events, so that the schemas stay out of its bundle, and ignores a kind
 * it does not know.
 */
export const machineStreamEventSchema = z
  .discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("snapshot"),
        hosts: z.array(hostReadStatusSchema),
        machines: z.array(machineSummarySchema),
        consoles: z
          .array(
            named("VirtualMachineConsoleStateDto", {
              ...machineRef,
              console: consoleAutomationSchema,
            }),
          )
          .optional()
          .meta({
            description:
              "The machines whose console an automation holds. Absent when none does.",
          }),
      })
      .meta({ description: "Everything the caller sees, sent first." }),
    z
      .object({ kind: z.literal("host"), host: hostReadStatusSchema })
      .meta({ description: "The host’s state or freshness changed." }),
    z
      .object({
        kind: z.literal("host-machines"),
        host: hostReadStatusSchema,
        machines: z.array(machineSummarySchema),
      })
      .meta({
        description: "The host was read again: these replace its machines.",
      }),
    z
      .object({ kind: z.literal("machine"), machine: machineSummarySchema })
      .meta({ description: "The machine was added or changed." }),
    z
      .object({ kind: z.literal("machine-removed"), ...machineRef })
      .meta({ description: "The caller no longer sees the machine." }),
    z
      .object({
        kind: z.literal("console"),
        ...machineRef,
        console: consoleAutomationSchema,
      })
      .meta({
        description:
          "An automation took or left the machine’s console, or changed whether viewers’ input is blocked. A machine without one is idle.",
      }),
  ])
  .meta({ id: "VirtualMachineStreamEventDto" });
export type MachineStreamEvent = z.output<typeof machineStreamEventSchema>;
