import { z } from "zod";
import { isoDateTimeField } from "../contracts/fields";
import {
  askSignInField,
  remoteDesktopFields,
  remoteDesktopHostField,
  remoteDesktopIdentitySchema,
  remoteDesktopViewFields,
} from "../contracts/remote-desktops";
import { remoteDesktopProtocols } from "../contracts/remote-desktop-values";
import { named, openEnum, request } from "../contracts/schema";

/**
 * Remote desktops that belong to a virtual machine: more ways to see it beside
 * its own console. Whoever may open the machine's console sees them.
 */

export const saveMachineConnectionSchema = request("SaveMachineConnectionDto", {
  ...remoteDesktopFields,
  host: remoteDesktopHostField.nullable().meta({
    description:
      "A host name or an IP address, which Rebroid's own server connects to. Null uses the address that the machine's host finds, and connects from that host.",
  }),
});
export type SaveMachineConnection = z.output<
  typeof saveMachineConnectionSchema
>;

export const machineConnectionSchema = named("MachineConnectionDto", {
  id: z.string(),
  name: z.string(),
  protocol: openEnum(remoteDesktopProtocols),
  host: z.string().nullable(),
  port: z.number(),
  ...remoteDesktopViewFields,
  identity: remoteDesktopIdentitySchema,
  createdAt: isoDateTimeField,
});
export type MachineConnection = z.output<typeof machineConnectionSchema>;

export const machineConnectionsSchema = named("MachineConnectionsDto", {
  connections: z.array(machineConnectionSchema),
  typedAddresses: z.boolean().meta({
    description:
      "False without the stream relay, through which Rebroid reaches addresses that were typed.",
  }),
  foundAddresses: z
    .enum(["available", "agent-update-needed", "unsupported"])
    .meta({
      description:
        "Whether the machine's host can connect to an address it finds itself. `unsupported` also on a host that Rebroid reaches over SSH: there a guest could claim the host's own address unnoticed.",
    }),
});
export type MachineConnections = z.output<typeof machineConnectionsSchema>;

export const createMachineConnectionSessionSchema = request(
  "CreateMachineConnectionSessionDto",
  {
    duringAutomation: z.boolean().default(false).meta({
      description:
        "Open it also while a workflow uses the machine without blocking viewers’ input.",
    }),
    askSignIn: askSignInField,
    filesOnly: z.boolean().default(false).meta({
      description:
        "SSH: signs in for the files of the computer alone. No terminal opens and the start command does not run.",
    }),
  },
);
export type CreateMachineConnectionSession = z.output<
  typeof createMachineConnectionSessionSchema
>;
