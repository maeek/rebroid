import { z } from "zod";
import {
  isReservedWorkspaceVariable,
  isWorkspaceImageReference,
  isWorkspaceRegistryUrl,
  isWorkspaceVariableName,
  workspaceRegistryLimits,
  workspaceSizeRange,
} from "./container-workspace-values";
import { isoDateTimeField } from "./fields";
import { named, request } from "./schema";

/** Catalogues of images that administrators add by a link, and the file behind such a link. */

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\p{Cc}]*$/u, "Must be one line of text.");

const { memoryMb, cpus } = workspaceSizeRange;

const fileImageSchema = z.object({
  id: z
    .string()
    .max(workspaceRegistryLimits.imageId)
    .regex(
      /^[a-z0-9][a-z0-9._-]*$/,
      "Must have only lower-case letters, digits, dots, hyphens and underscores.",
    ),
  name: text(workspaceRegistryLimits.name).min(1),
  description: text(workspaceRegistryLimits.description).default(""),
  /** The console puts one that it does not know under Other. */
  category: text(40).default("other"),
  image: z
    .string()
    .refine(isWorkspaceImageReference, "Must be a full image name."),
  downloadMb: z.number().positive().nullable().default(null),
  memoryMb: z.int().min(memoryMb.min).max(memoryMb.max).default(2_048),
  cpus: z.number().min(cpus.min).max(cpus.max).default(1),
  /** The variable whose words the image adds to the start of its app. */
  argumentsVariable: z
    .string()
    .refine(
      (name) =>
        isWorkspaceVariableName(name) && !isReservedWorkspaceVariable(name),
      "Must be a variable that Rebroid does not set.",
    )
    .optional(),
});

/** The JSON file of a registry. What a later format adds is left out, so that a file can serve several releases. */
export const workspaceRegistryFileSchema = z.object({
  version: z.literal(1),
  name: text(workspaceRegistryLimits.name).min(1),
  images: z
    .array(fileImageSchema)
    .max(workspaceRegistryLimits.images)
    .refine(
      (images) => new Set(images.map(({ id }) => id)).size === images.length,
      "Each id can be there once.",
    ),
});
export type WorkspaceRegistryFile = z.output<
  typeof workspaceRegistryFileSchema
>;

export const saveWorkspaceRegistrySchema = request("SaveWorkspaceRegistryDto", {
  url: z
    .string()
    .trim()
    .refine(
      isWorkspaceRegistryUrl,
      "Enter an address that starts with https://.",
    )
    .meta({ example: "https://example.com/rebroid/registry.json" }),
});
export type SaveWorkspaceRegistry = z.output<
  typeof saveWorkspaceRegistrySchema
>;

export const workspaceRegistrySchema = named("WorkspaceRegistryDto", {
  id: z.string(),
  name: z.string(),
  url: z.string(),
  images: z.number().meta({ description: "How many images it has." }),
  templates: z.number().meta({
    description: "How many templates use one of its images.",
  }),
  refreshedAt: isoDateTimeField.meta({
    description: "When Rebroid read the file. It never does so by itself.",
  }),
});
export type WorkspaceRegistry = z.output<typeof workspaceRegistrySchema>;

export const workspaceRegistriesSchema = named("WorkspaceRegistriesDto", {
  builtInImages: z.number().meta({
    description: "How many images this release brings.",
  }),
  registries: z.array(workspaceRegistrySchema),
});
export type WorkspaceRegistries = z.output<typeof workspaceRegistriesSchema>;
