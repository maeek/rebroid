import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { uploadApkWithProgress } from '@/features/applications/apks/upload'
import { toast } from '@/hooks/use-toast'
import { apkSizeLabel, isFileWithinApkLimit } from '@/shared/model/settings/use-orchestrator-ui-settings'
import type { UploadTransfer } from '@/lib/http/upload-transfer'
import type { UploadedApk } from '@/shared/contracts/application'

type ApkUploadTranslator = ReturnType<typeof useTranslations<'applications.apks.upload'>>

type UploadApkWithFeedbackOptions = {
  errorTitle: string
  file: File
  maxApkUploadSizeMb: number
  onProgress?: (progress: number) => void
  onTransfer?: (transfer: UploadTransfer) => void
  onError?: (message: string) => void
  /** Translates the feedback; `useUploadApkWithFeedback()` passes it. */
  t: ApkUploadTranslator
}

export const uploadApkWithFeedback = async ({
  errorTitle,
  file,
  maxApkUploadSizeMb,
  onProgress,
  onTransfer,
  onError,
  t
}: UploadApkWithFeedbackOptions): Promise<UploadedApk | null> => {
  if (!isFileWithinApkLimit(file, maxApkUploadSizeMb)) {
    const limit = apkSizeLabel(maxApkUploadSizeMb)
    if (onError) onError(t('tooLargeInline', { limit }))
    else toast({ title: t('tooLarge'), description: t('tooLargeDescription', { limit }), variant: 'danger' })
    return null
  }

  try {
    return await uploadApkWithProgress({ file, onProgress, onTransfer, failureMessage: t('failed') })
  } catch (error) {
    const description = error instanceof Error ? error.message : t('retry')
    if (onError) onError(description)
    else toast({ title: errorTitle, description, variant: 'danger' })
    return null
  }
}

/** `uploadApkWithFeedback` with its feedback in the active language. */
export const useUploadApkWithFeedback = () => {
  const t = useTranslations('applications.apks.upload')
  return useMemo(
    () => (options: Omit<UploadApkWithFeedbackOptions, 't'>) => uploadApkWithFeedback({ ...options, t }),
    [t]
  )
}
