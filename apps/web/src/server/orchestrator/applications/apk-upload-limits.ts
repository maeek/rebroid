/** Limits shared by browser and public API APK uploads to a personal library. */
export const apkUploadLimits = {
  maxBytes: 512 * 1024 * 1024,
  tooLargeMessage: 'APK upload exceeds the 512 MB limit.',
  /** Personal uploads allowed per rate-limit window. */
  personalUploadsPerWindow: 20,
  rateLimitWindowMs: 15 * 60 * 1000
} as const
