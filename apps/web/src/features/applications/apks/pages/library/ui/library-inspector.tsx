'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useFormatters } from '@/lib/use-formatters'
import { ApkDetailsDrawer } from '../../registry/apk-details-drawer'
import { entryActions, entryLabel } from '../model/library-grid'
import { useExclusionText } from '../model/use-exclusion-text'
import { ApkLibraryDetails } from './library-details'
import type { ApkLibraryAction, ApkLibraryEntry } from '@/shared/contracts/apk-library'

/** The details of an APK and its actions, where there is no room for the panel beside the list. */
export const ApkLibraryInspector = ({
  entry,
  close,
  canBlock,
  canDelete,
  disabled,
  onAction
}: {
  entry: ApkLibraryEntry | null
  close: () => void
  canBlock: boolean
  canDelete: boolean
  disabled: boolean
  onAction: (action: ApkLibraryAction, entries: ApkLibraryEntry[]) => void
}) => {
  const t = useTranslations('applications.apks.library.inspector')
  const tStatus = useTranslations('applications.apks.status')
  const formatters = useFormatters()
  const exclusionText = useExclusionText()
  const reasonId = useId()

  const actions = (shown: ApkLibraryEntry) => {
    const offered = entryActions(shown, { canBlock, canDelete })
    if (!offered.any) return null
    return (
      <>
        <div className='-mx-2 flex flex-wrap gap-x-2 gap-y-1'>
          {offered.block ? (
            <Button
              variant='danger-ghost'
              disabled={disabled}
              onClick={() => onAction('block', [shown])}
            >
              {t('block')}
            </Button>
          ) : null}
          {offered.unblock ? (
            <Button
              variant='ghost'
              disabled={disabled}
              onClick={() => onAction('unblock', [shown])}
            >
              {t('unblock')}
            </Button>
          ) : null}
          {offered.delete ? (
            <Button
              variant='danger-ghost'
              disabled={disabled || Boolean(offered.deleteExclusion)}
              aria-describedby={offered.deleteExclusion ? reasonId : undefined}
              onClick={() => onAction('delete', [shown])}
            >
              {t('delete')}
            </Button>
          ) : null}
        </div>
        {offered.delete && offered.deleteExclusion ? (
          <p
            id={reasonId}
            className='text-xs text-foreground-muted [overflow-wrap:anywhere]'
          >
            {t('deleteUnavailable', { reason: exclusionText(offered.deleteExclusion) })}
          </p>
        ) : null}
      </>
    )
  }

  return (
    <ApkDetailsDrawer
      apk={entry}
      onClose={close}
      title={entryLabel}
      summary={shown =>
        t('summary', {
          status: shown.rules.length ? tStatus('blocked') : tStatus('ready'),
          size: shown.sizeBytes === null ? t('fileRemoved') : formatters.bytes(shown.sizeBytes)
        })
      }
      actions={actions}
    >
      {shown => <ApkLibraryDetails entry={shown} />}
    </ApkDetailsDrawer>
  )
}
