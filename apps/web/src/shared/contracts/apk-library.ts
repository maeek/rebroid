import type { ApkLibraryEntry, ApkLibraryMutation } from '@rebroid/core/contracts/apks'

export type {
  ApkLibraryEntry,
  ApkLibraryMutation,
  ApkLibraryMutationResult,
  UploadedApkChoice as ApkChoice
} from '@rebroid/core/contracts/apks'

export type ApkBlockScope = NonNullable<ApkLibraryMutation['scope']>
export type ApkLibraryAction = ApkLibraryMutation['action']
export type ApkLibraryData = { entries: ApkLibraryEntry[]; canDelete: boolean; canBlock: boolean }
