'use client'

import { useTranslations } from 'next-intl'
import { StateView } from '@/shared/ui/state-view'
import { MachineFileBrowser } from './machine-file-browser'
import type { SessionFiles } from './session-files'

/** The files of a computer behind an SSH session. They are reached only over that session, so there are none without. */
export const SessionFilesSection = ({
  files,
  onConnect
}: {
  /** Null while no session is open. */
  files: SessionFiles | null
  /** Left out where no session can open. */
  onConnect?: () => void
}) => {
  const t = useTranslations('sharedUi.machineFiles.session')
  if (files) return <MachineFileBrowser source={files} />
  return (
    <StateView
      scope='section'
      kind='unavailable'
      artwork='files'
      title={t('title')}
      description={t('description')}
      actions={onConnect ? [{ label: t('connect'), onClick: onConnect, variant: 'primary' }] : []}
    />
  )
}
