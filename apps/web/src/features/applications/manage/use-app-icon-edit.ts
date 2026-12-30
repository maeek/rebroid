import { useState, type ChangeEvent } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { optimizeIconFile } from '@/shared/model/media/icon-metadata'
import { apkSizeLabel, isFileWithinApkLimit } from '@/shared/model/settings/use-orchestrator-ui-settings'

/** Prepares the icon file that a person picks, and says why one cannot be used. */
export const useAppIconEdit = ({ maxSizeMb, onIcon }: { maxSizeMb: number; onIcon: (icon: string) => void }) => {
  const t = useTranslations('applications.manage.form')
  const failureText = useFailureText()
  const [preparing, setPreparing] = useState(false)
  const [error, setError] = useState<string>()

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || preparing) return
    if (!isFileWithinApkLimit(file, maxSizeMb)) {
      setError(t('iconTooLarge', { size: apkSizeLabel(maxSizeMb) }))
      return
    }
    setError(undefined)
    setPreparing(true)
    try {
      onIcon(await optimizeIconFile(file))
    } catch (cause) {
      setError(failureText.message(cause, t('iconPrepareFailed')))
    } finally {
      setPreparing(false)
    }
  }

  return { pick, preparing, error, setError }
}
