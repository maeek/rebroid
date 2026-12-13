'use client'

import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { formatBackupTime, restoreResultWarnings } from './model/restore-presentation'
import type { RestoreResult } from '@/shared/contracts/backups'

const restoredFrom = ({ backup }: RestoreResult) =>
  `${backup.fileName}, made ${formatBackupTime(backup.createdAt)} by Rebroid ${backup.rebroidVersion}.`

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
  const dismiss = (
    <MutationButton
      size='sm'
      variant='ghost'
      pending={dismissing}
      pendingLabel='Dismissing…'
      onClick={onDismiss}
    >
      Dismiss
    </MutationButton>
  )
  if (result.status !== 'succeeded') {
    const rolledBack = result.status === 'rolled_back'
    return (
      <Notice
        tone='danger'
        title={rolledBack ? 'Restore failed and was rolled back' : 'Restore failed'}
        description={`${result.error ?? 'The restore did not finish.'} ${
          rolledBack ? 'Rebroid started on the state it had before the restore.' : 'Check the orchestrator logs.'
        }`}
        actions={dismiss}
      >
        <p className='text-foreground-muted'>Tried to restore {restoredFrom(result)}</p>
      </Notice>
    )
  }
  const warnings = restoreResultWarnings(result)
  const kept = result.preRestoreFolder
    ? ` The replaced state is kept in ${result.preRestoreFolder} in the backups directory.`
    : ''
  return (
    <Notice
      tone={warnings.length ? 'warning' : 'success'}
      title={warnings.length ? 'Backup restored with warnings' : 'Backup restored'}
      description={`Restored ${restoredFrom(result)}${kept}`}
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
