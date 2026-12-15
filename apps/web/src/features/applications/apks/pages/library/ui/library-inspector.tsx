'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { useFormatters } from '@/lib/use-formatters'
import { DetailFields } from '@/shared/ui/detail-fields'
import { availableBlockScopes, entryLabel } from '../model/library-grid'
import type { ApkLibraryAction, ApkLibraryEntry } from '@/shared/contracts/apk-library'

export const ApkLibraryInspector = ({
  entry,
  close,
  canBlock,
  canDelete,
  onAction
}: {
  entry: ApkLibraryEntry | null
  close: () => void
  canBlock: boolean
  canDelete: boolean
  onAction: (action: ApkLibraryAction, entries: ApkLibraryEntry[]) => void
}) => {
  const t = useTranslations('applications.apks.library.inspector')
  const tStatus = useTranslations('applications.apks.status')
  const tScope = useTranslations('applications.apks.scope')
  const formatters = useFormatters()
  // Backend inspection codes: show the code itself when a new one has no message yet.
  const playServicesText = (value: string) => {
    const key = `playServices.${value}` as 'playServices.unknown'
    return t.has(key) ? t(key) : value
  }
  const evidenceText = (value: string) => {
    const key = `evidence.${value}` as 'evidence.analysis_failed'
    return t.has(key) ? t(key) : value
  }
  const { payload, onOpenChangeComplete } = useDialogPayload(entry)
  const displayed = payload ?? entry
  const showBlock = canBlock && displayed && availableBlockScopes([displayed], 'block').length > 0
  const showUnblock = canBlock && Boolean(displayed?.rules.length)
  const showDelete = canDelete && displayed && displayed.sizeBytes !== null
  return (
    <Sheet
      open={Boolean(entry)}
      onOpenChange={open => {
        if (!open) close()
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <SheetContent className='grid h-dvh w-full grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-lg'>
        {displayed ? (
          <>
            <SheetHeader className='px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4 pr-16 text-left sm:px-6 sm:pr-16'>
              <SheetTitle
                translate='no'
                className='line-clamp-2 text-pretty [overflow-wrap:anywhere]'
              >
                {entryLabel(displayed)}
              </SheetTitle>
              <SheetDescription>
                {t('summary', {
                  status: displayed.rules.length ? tStatus('blocked') : tStatus('ready'),
                  size: displayed.sizeBytes === null ? t('fileRemoved') : formatters.bytes(displayed.sizeBytes)
                })}
              </SheetDescription>
            </SheetHeader>
            <div className='scrollbar-thin grid content-start gap-5 overflow-y-auto transform-gpu overscroll-contain px-5 pb-5 sm:px-6'>
              <DetailFields
                title={t('fileDetails')}
                fields={[
                  ...(displayed.sizeBytes !== null
                    ? [
                        {
                          label: t('usedBy'),
                          value: displayed.apps.map(app => app.name).join(', ') || t('noDevices'),
                          fullWidth: true
                        }
                      ]
                    : []),
                  ...(displayed.sha256
                    ? [{ label: t('filename'), value: displayed.originalName, fullWidth: true }]
                    : []),
                  ...(displayed.packageName
                    ? [{ label: t('packageName'), value: displayed.packageName, code: true, fullWidth: true }]
                    : []),
                  ...(displayed.sha256
                    ? [
                        {
                          label: 'SHA-256',
                          value: displayed.sha256,
                          copyValue: displayed.sha256,
                          code: true,
                          fullWidth: true
                        }
                      ]
                    : []),
                  ...(displayed.uploads ? [{ label: t('uploadRecords'), value: displayed.uploads }] : []),
                  ...(displayed.isShared ? [{ label: t('availability'), value: t('sharedLibrary') }] : []),
                  ...(displayed.ownerUserIds.length
                    ? [{ label: t('uploaderIds'), value: displayed.ownerUserIds.join(', '), fullWidth: true }]
                    : [])
                ]}
              />
              {displayed.googlePlayServices || displayed.inspectionEvidence.length ? (
                <DetailFields
                  title={t('inspection')}
                  fields={[
                    {
                      label: t('playServicesLabel'),
                      value: displayed.googlePlayServices ? playServicesText(displayed.googlePlayServices) : null,
                      fullWidth: true
                    },
                    ...(displayed.inspectionEvidence.length
                      ? [
                          {
                            label: t('findings'),
                            value: displayed.inspectionEvidence.map(evidenceText).join('\n'),
                            fullWidth: true
                          }
                        ]
                      : [])
                  ]}
                />
              ) : null}
              {displayed.rules.length ? (
                <DetailFields
                  title={t('activeBlocks')}
                  fields={displayed.rules.map(rule => ({
                    label: tScope(rule.scope),
                    value: (
                      <>
                        <code
                          translate='no'
                          className='block'
                        >
                          {rule.value}
                        </code>
                        {rule.reason}
                      </>
                    ),
                    fullWidth: true
                  }))}
                />
              ) : null}
            </div>
            {showBlock || showUnblock || showDelete ? (
              <div className='flex flex-wrap gap-x-2 gap-y-1 border-t border-surface-border/50 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6'>
                {showBlock ? (
                  <Button
                    variant='danger-ghost'
                    onClick={() => onAction('block', [displayed])}
                  >
                    {t('block')}
                  </Button>
                ) : null}
                {showUnblock ? (
                  <Button
                    variant='ghost'
                    onClick={() => onAction('unblock', [displayed])}
                  >
                    {t('unblock')}
                  </Button>
                ) : null}
                {showDelete ? (
                  <Button
                    variant='danger-ghost'
                    disabled={displayed.apps.length > 0}
                    onClick={() => onAction('delete', [displayed])}
                  >
                    {t('delete')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
