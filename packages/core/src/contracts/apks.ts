import { z } from "zod";
import { isoDateTimeField } from "./fields";
import { named, request } from "./schema";

/** The requests and answers of uploaded APKs and the APK library. The upload itself is a multipart body. */

const apkBlockScopeField = z.enum(["sha256", "package"]);

const googlePlayServicesVerdictField = z.enum([
  "required",
  "likely",
  "not_detected",
  "unknown",
]);

const googlePlayServicesEvidenceField = z.array(
  z.enum([
    "manifest_gms_version",
    "manifest_google_shared_library",
    "manifest_fcm_receiver",
    "manifest_google_service_binding",
    "dex_google_play_services",
    "dex_play_core",
    "dex_play_integrity",
    "dex_firebase_messaging",
    "analysis_failed",
    "dex_scan_limit_exceeded",
  ]),
);

// Uploads

const uploadedApkFields = {
  id: z.string(),
  displayName: z.string().nullable(),
  originalName: z.string(),
  packageName: z.string().nullable(),
  sha256: z.string(),
  sizeBytes: z.number(),
  isShared: z.boolean(),
};

export const uploadedApkSchema = named("UploadedApkResponseDto", {
  ...uploadedApkFields,
  ownerUserId: z.string().nullable(),
  extractedIconDataUrl: z.string().nullable(),
  googlePlayServices: named("GooglePlayServicesAnalysisDto", {
    verdict: googlePlayServicesVerdictField,
    evidence: googlePlayServicesEvidenceField,
    analysisVersion: z.number().meta({ example: 1 }),
  }),
  createdAt: isoDateTimeField,
  updatedAt: isoDateTimeField,
});
export type UploadedApk = z.output<typeof uploadedApkSchema>;

/** An APK its owner may choose for a device. */
export const uploadedApkChoiceSchema = named("UploadedApkChoiceDto", {
  ...uploadedApkFields,
  createdAt: isoDateTimeField,
});
export type UploadedApkChoice = z.output<typeof uploadedApkChoiceSchema>;

const ownerUserIdField = z.string().regex(/\S/).meta({ example: "admin" });

export const apkOwnerQuerySchema = z.strictObject({
  ownerUserId: ownerUserIdField.optional(),
});
export type ApkOwnerQuery = z.output<typeof apkOwnerQuerySchema>;

export const apkChoicesQuerySchema = z.strictObject({
  ownerUserId: ownerUserIdField,
});
export type ApkChoicesQuery = z.output<typeof apkChoicesQuerySchema>;

export const apkLookupQuerySchema = z.strictObject({
  sha256: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/)
    .meta({
      example:
        "9d1e7fdf5f9f4d0e9f3e3a7a66a9ac884e7b68be3e0dd41d7dfc9f4e5ddbdc91",
    }),
  ownerUserId: ownerUserIdField.optional(),
});
export type ApkLookupQuery = z.output<typeof apkLookupQuerySchema>;

// Library

export const apkLibraryEntrySchema = named("ApkLibraryEntryDto", {
  id: z.string().meta({
    description:
      "The file as `sha256:` and its hash, or a block rule without a file as its scope and value.",
  }),
  originalName: z.string(),
  displayName: z.string().nullable(),
  sha256: z.string().nullable(),
  packageName: z.string().nullable(),
  sizeBytes: z.number().nullable(),
  ownerUserIds: z.array(z.string()),
  isShared: z.boolean(),
  uploads: z.number(),
  apps: z.array(
    named("ApkLibraryAppDto", { id: z.string(), name: z.string() }),
  ),
  googlePlayServices: googlePlayServicesVerdictField.nullable(),
  inspectionEvidence: googlePlayServicesEvidenceField,
  rules: z.array(
    named("ApkLibraryRuleDto", {
      scope: apkBlockScopeField,
      value: z.string(),
      reason: z.string(),
    }),
  ),
});
export type ApkLibraryEntry = z.output<typeof apkLibraryEntrySchema>;

export const apkLibraryMutationSchema = request("ApkLibraryMutationDto", {
  action: z.enum(["block", "unblock", "delete"]),
  /** The ids of library entries, which are not upload ids. */
  ids: z.array(z.string().min(1).max(300)).min(1).max(100),
  scope: apkBlockScopeField.optional(),
  reason: z.string().trim().max(500).optional(),
});
export type ApkLibraryMutation = z.output<typeof apkLibraryMutationSchema>;

export const apkLibraryMutationResultSchema = named(
  "ApkLibraryMutationResultDto",
  {
    changed: z.array(z.string()),
    skipped: z.array(
      named("ApkLibrarySkippedDto", { id: z.string(), reason: z.string() }),
    ),
    bytesFreed: z.number(),
  },
);
export type ApkLibraryMutationResult = z.output<
  typeof apkLibraryMutationResultSchema
>;
