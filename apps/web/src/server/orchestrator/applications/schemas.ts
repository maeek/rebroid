import { z } from 'zod'
import { contractObject, jsonObject } from '../response-schema'
import type { ApkChoice, ApkLibraryEntry, ApkLibraryMutationResult } from '@/shared/contracts/apk-library'
import type { UploadedApk } from '@/shared/contracts/application'

export const uploadedApkSchema = contractObject<UploadedApk>()({
  id: z.string(),
  ownerUserId: z.string().nullable(),
  isShared: z.boolean(),
  originalName: z.string(),
  sha256: z.string(),
  sizeBytes: z.number(),
  extractedIconDataUrl: z.string().nullable(),
  displayName: z.string().nullable(),
  packageName: z.string().nullable(),
  googlePlayServices: jsonObject,
  createdAt: z.string(),
  updatedAt: z.string()
})

export const apkChoiceSchema = contractObject<ApkChoice>()({
  id: z.string(),
  isShared: z.boolean(),
  originalName: z.string(),
  sha256: z.string(),
  sizeBytes: z.number(),
  displayName: z.string().nullable(),
  packageName: z.string().nullable()
})

export const apkLibraryEntrySchema = contractObject<ApkLibraryEntry>()({
  id: z.string(),
  originalName: z.string(),
  displayName: z.string().nullable(),
  sha256: z.string().nullable(),
  packageName: z.string().nullable(),
  sizeBytes: z.number().nullable(),
  ownerUserIds: z.array(z.string()),
  isShared: z.boolean(),
  uploads: z.number(),
  apps: z.array(jsonObject),
  googlePlayServices: z.string().nullable(),
  inspectionEvidence: z.array(z.string()),
  rules: z.array(jsonObject)
})

export const apkLibraryMutationResultSchema = contractObject<ApkLibraryMutationResult>()({
  changed: z.array(z.string()),
  skipped: z.array(jsonObject),
  bytesFreed: z.number()
})
