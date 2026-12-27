import { z } from "zod";
import { isoDateTimeField } from "./fields";
import { machineFileLimits } from "./machine-file-values";
import { named, openEnum, request } from "./schema";

/** The files a machine shows beside its screen, of whatever kind the machine is. */

/** Below the folder a machine shares, without a way out of it. Empty is that folder. */
const folderPathField = z
  .string()
  .max(machineFileLimits.path)
  .refine(
    (path) =>
      !/[\0-\x1f\x7f]/.test(path) &&
      path
        .split("/")
        .every((name) => name !== "." && name !== ".." && (name || !path)),
    { error: "Enter the path of a file or folder." },
  );

export const machineFolderQuerySchema = request("MachineFolderQueryDto", {
  path: folderPathField.default("").meta({
    description: "Below the folder the machine shares. Empty is that folder.",
    example: "reports/2026",
  }),
});
export type MachineFolderQuery = z.output<typeof machineFolderQuerySchema>;

export const machineFileQuerySchema = request("MachineFileQueryDto", {
  path: folderPathField.min(1).meta({ example: "reports/2026/may.pdf" }),
});
export type MachineFileQuery = z.output<typeof machineFileQuerySchema>;

export const machineUploadQuerySchema = request("MachineUploadQueryDto", {
  path: folderPathField.default("").meta({
    description: "The folder that takes the file, below the shared folder.",
  }),
  name: z
    .string()
    .min(1)
    .max(machineFileLimits.name)
    .refine(
      (name) => !/[\0-\x1f\x7f/\\]/.test(name) && name !== "." && name !== "..",
      { error: "Enter the name of a file." },
    )
    .meta({ example: "may.pdf" }),
});
export type MachineUploadQuery = z.output<typeof machineUploadQuerySchema>;

export const machineUploadSchema = named("MachineUploadDto", {
  name: z.string().meta({
    description:
      "The name the file got, which has a number when the folder had one of that name.",
  }),
});
export type MachineUpload = z.output<typeof machineUploadSchema>;

export const machineFilesSchema = named("MachineFilesDto", {
  entries: z.array(
    named("MachineFileDto", {
      name: z.string(),
      kind: openEnum(["file", "folder"]),
      bytes: z.number().nullable().meta({
        description: "Null for a folder.",
      }),
      modifiedAt: isoDateTimeField.nullable(),
    }),
  ),
  truncated: z.boolean().meta({
    description: "Whether the folder holds more than the answer.",
  }),
  root: z.string().optional().meta({
    description:
      "The topmost folder that can be opened, as a path like those of the requests. Left out where that is the whole shared folder.",
    example: "Downloads",
  }),
});
export type MachineFiles = z.output<typeof machineFilesSchema>;
export type MachineFile = MachineFiles["entries"][number];
