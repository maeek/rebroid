import { z } from "zod";
import { named, request } from "../contracts/schema";
import { defaultGuestToolsUrl, isGuestToolsUrl } from "./limits";

export const approveGuestToolsSchema = request("ApproveGuestToolsDto", {
  approved: z.boolean().meta({
    description:
      "Whether everyone who can see a machine of the host may insert this disc into it.",
  }),
});
export type ApproveGuestTools = z.output<typeof approveGuestToolsSchema>;

export const downloadGuestToolsSchema = request("DownloadGuestToolsDto", {
  url: z.string().trim().refine(isGuestToolsUrl).meta({
    description: "The HTTPS address of an ISO image.",
    example: defaultGuestToolsUrl,
  }),
  sha256: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[0-9a-f]{64}$/)
    .nullable()
    .default(null)
    .meta({
      description:
        "What the image must hash to. Null keeps the image whatever its hash is.",
    }),
});
export type DownloadGuestTools = z.output<typeof downloadGuestToolsSchema>;

export const insertGuestToolsSchema = request("InsertGuestToolsDto", {
  id: z.uuid(),
  replace: z.boolean().default(false).meta({
    description:
      "Also when another disc has to come out of the machine’s CD drive.",
  }),
});
export type InsertGuestTools = z.output<typeof insertGuestToolsSchema>;

// ---------- answers ----------

const appliesAt = z.enum(["now", "next-start"]).meta({
  description:
    "`next-start`: a running machine without a CD drive gets one when it is shut down and started.",
});

export const guestToolsDownloadSchema = named("GuestToolsDownloadDto", {
  volume: z.string().meta({
    description:
      "The volume that the image becomes. It is approved once it is complete; the job `guest_tools_download` says how it goes.",
  }),
  sizeBytes: z.number(),
});
export type GuestToolsDownload = z.output<typeof guestToolsDownloadSchema>;

export const machineGuestToolsSchema = named("MachineGuestToolsDto", {
  tools: z
    .array(
      named("GuestToolsImageDto", {
        id: z.string().meta({ format: "uuid" }),
        name: z.string().meta({ description: "The name of its file." }),
      }),
    )
    .meta({
      description:
        "The discs that administrators approved on the machine’s host.",
    }),
  inserted: named("InsertedGuestToolsDto", {
    id: z.string().meta({ format: "uuid" }),
    appliesAt,
  })
    .nullable()
    .meta({ description: "The approved disc in the machine’s CD drive." }),
  replacesDisc: z.boolean().meta({
    description:
      "Whether inserting takes another disc out of the drive, so that it needs `replace`.",
  }),
});
export type MachineGuestTools = z.output<typeof machineGuestToolsSchema>;

export const guestToolsChangeSchema = named("GuestToolsChangeDto", {
  appliesAt,
});
export type GuestToolsChange = z.output<typeof guestToolsChangeSchema>;
