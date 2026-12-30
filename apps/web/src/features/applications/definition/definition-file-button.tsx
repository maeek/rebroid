'use client'

import { useTranslations } from 'next-intl'
import { PickFileButton } from '@/shared/ui/pick-file-button'
import { deviceDefinitionAccept } from './device-definition-limits'

/** Picks a device definition file. */
export const DefinitionFileButton = ({
  disabled = false,
  pending,
  onFile
}: {
  disabled?: boolean
  pending: boolean
  onFile: (file: File) => void
}) => {
  const t = useTranslations('applications.definition')
  return (
    <PickFileButton
      accept={deviceDefinitionAccept}
      inputLabel={t('file')}
      label={t('import')}
      pendingLabel={t('importing')}
      pending={pending}
      disabled={disabled}
      onFile={onFile}
    />
  )
}
