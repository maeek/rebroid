import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useUploadApkWithFeedback } from '@/features/applications/apks/upload-apk-with-feedback'
import { useFailureText } from '@/hooks/use-failure-text'
import type { UploadTransfer } from '@/lib/http/upload-transfer'
import type { UploadedApk } from '@/shared/contracts/application'

/** The APK a device will switch to when the configuration is saved, with its upload in progress. */
export const useAppManageApk = ({
  maxApkUploadSizeMb,
  canReplace,
  canUpload
}: {
  maxApkUploadSizeMb: number
  canReplace: boolean
  canUpload: boolean
}) => {
  const t = useTranslations('applications.manage.apk')
  const failureText = useFailureText()
  const uploadApkWithFeedback = useUploadApkWithFeedback()
  const [selected, setSelected] = useState<UploadedApk | null>(null)
  const [pendingName, setPendingName] = useState<string | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [transfer, setTransfer] = useState<UploadTransfer | null>(null)
  const [error, setError] = useState<string>()

  const choose = (apk: UploadedApk) => {
    if (!canReplace) return
    setError(undefined)
    setSelected(apk)
  }

  const upload = async (file: File | null) => {
    if (!file || pendingName !== null || !canReplace || !canUpload) return
    setPendingName(file.name)
    setError(undefined)
    try {
      const uploaded = await uploadApkWithFeedback({
        errorTitle: t('uploadErrorTitle'),
        file,
        maxApkUploadSizeMb,
        onProgress: setProgress,
        onTransfer: setTransfer,
        onError: setError
      })
      if (uploaded) setSelected(uploaded)
    } catch (cause) {
      setError(failureText.message(cause, t('uploadFailed')))
    } finally {
      setPendingName(null)
      setProgress(null)
      setTransfer(null)
    }
  }

  return {
    selected,
    pendingName,
    progress,
    transfer,
    error,
    uploading: pendingName !== null,
    choose,
    upload,
    setError,
    clear: () => {
      setSelected(null)
      setError(undefined)
    }
  }
}
