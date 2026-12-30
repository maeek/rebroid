'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { useFormatters } from '@/lib/use-formatters'
import { formatBackupTime, restoreResultWarnings, type BackupsTranslator } from './model/restore-presentation'
import type { Formatters } from '@/lib/formatters'
import type { RestoreResult } from '@/shared/contracts/backups'

const restoredFrom = (t: BackupsTranslator, formatters: Formatters, { backup }: RestoreResult) =>
  t('restoreResult.restoredFrom', {
    fileName: backup.fileName,
    createdAt: formatBackupTime(backup.createdAt, formatters),
    version: backup.rebroidVersion
  })

/** The last restore, shown on the Backups page until an administrator dismisses it. */
export const RestoreResultNotice = ({
  result,
  dismissing = false,
  onDismiss
}: {
  result: RestoreResult
  dismissing?: boolean
  onDismiss: () => void
}) => {
  const t = useTranslations('settingsBackups')
  const formatters = useFormatters()
  const format = useFormatter()
  const dismiss = (
    <MutationButton
      size='sm'
      variant='ghost'
      pending={dismissing}
      pendingLabel={t('restoreResult.dismissing')}
      onClick={onDismiss}
    >
      {t('restoreResult.dismiss')}
    </MutationButton>
  )
  if (result.status !== 'succeeded') {
    const rolledBack = result.status === 'rolled_back'
    return (
      <Notice
        tone='danger'
        title={rolledBack ? t('restoreResult.failedRolledBack') : t('restoreResult.failed')}
        description={t(rolledBack ? 'restoreResult.rolledBackDescription' : 'restoreResult.failedDescription', {
          error: result.error ?? t('restoreResult.didNotFinish')
        })}
        actions={dismiss}
      >
        <p className='text-foreground-muted'>
          {t('restoreResult.triedToRestore', { source: restoredFrom(t, formatters, result) })}
        </p>
      </Notice>
    )
  }
  const warnings = restoreResultWarnings(t, format, result)
  const source = restoredFrom(t, formatters, result)
  return (
    <Notice
      tone={warnings.length ? 'warning' : 'success'}
      title={warnings.length ? t('restoreResult.restoredWithWarnings') : t('restoreResult.restored')}
      description={
        result.preRestoreFolder
          ? t('restoreResult.restoredKeptDescription', { source, folder: result.preRestoreFolder })
          : t('restoreResult.restoredDescription', { source })
      }
      actions={dismiss}
    >
      {warnings.length ? (
        <ul className='mt-1 grid gap-0.5 text-foreground-muted'>
          {warnings.map(line => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
    </Notice>
  )
}
