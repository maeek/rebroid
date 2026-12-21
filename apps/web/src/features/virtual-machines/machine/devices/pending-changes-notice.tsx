'use client'

import { useMemo, useState } from 'react'
import { IconArrowBackUp, IconClockHour4, IconListDetails } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ChangeList, ChangeTally, type ChangeListItem, type ChangeStatus } from './change-list'
import { useChangeLabels } from './definition-review-dialog'
import { formatReviewXml } from './definition-review-model'
import { DefinitionXmlDiff } from './definition-xml-diff'
import { deviceOptionLabel } from './xml-device-field-options'
import type { VirtualMachinePendingChange, VirtualMachinePendingChanges } from '@/shared/contracts/virtual-machines'

const statusOf: Record<VirtualMachinePendingChange['change'], ChangeStatus> = {
  added: 'add',
  removed: 'remove',
  changed: 'update'
}

const words = (value: string) => value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase())

/**
 * Says that a running machine has hardware changes waiting for its next start. The changes open in a dialog as
 * the running value and the next one, and can be dropped so the machine keeps the hardware it runs with.
 */
export const PendingChangesNotice = ({
  pending,
  nameOf,
  onSelect,
  onDiscard,
  discarding = false,
  unsavedEdits = false
}: {
  pending: VirtualMachinePendingChanges | undefined
  /** The name the editor shows for a device or setting, when it has one. */
  nameOf: (change: VirtualMachinePendingChange) => string
  /** Opens the editor's panel for a change, when it has one. */
  onSelect?: (change: VirtualMachinePendingChange) => (() => void) | undefined
  /** Drops the waiting changes; resolves true once they are gone. Absent when the caller may not. */
  onDiscard?: () => Promise<boolean>
  discarding?: boolean
  /** The editor has edits that are not saved: dropping the waiting changes reloads it without them. */
  unsavedEdits?: boolean
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const p = useTranslations('virtualMachines.machine.devices.pending')
  const r = useTranslations('virtualMachines.machine.devices.review')
  const labels = useChangeLabels()
  const [listOpen, setListOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [view, setView] = useState<'settings' | 'xml'>('settings')
  const xml = pending?.xml
  const comparison = useMemo(
    () => (xml ? { before: formatReviewXml(xml.running), after: formatReviewXml(xml.next) } : null),
    [xml]
  )
  if (!pending?.running || pending.changes.length === 0) return null
  const count = pending.changes.length

  const fieldLabel = (change: VirtualMachinePendingChange, name: string) => {
    if (change.kind && t.has(`fields.${change.kind}.${name}` as never))
      return t(`fields.${change.kind}.${name}` as never)
    if (t.has(`resources.${name}` as never)) return t(`resources.${name}` as never)
    return words(name)
  }
  const items: ChangeListItem[] = pending.changes.map(change => {
    const select = onSelect?.(change)
    const name = nameOf(change)
    const kindName = change.kind && t.has(`kinds.${change.kind}` as never) ? t(`kinds.${change.kind}` as never) : null
    return {
      id: change.id,
      title: kindName && kindName !== name ? kindName : name,
      subtitle: kindName && kindName !== name ? name : undefined,
      status: statusOf[change.change],
      emptyNote: p('xmlOnly'),
      fields: change.fields.map(field => ({
        id: field.name,
        label: fieldLabel(change, field.name),
        before: field.running === null ? null : deviceOptionLabel(field.running),
        after: field.next === null ? null : deviceOptionLabel(field.next)
      })),
      onSelect: select
        ? () => {
            setListOpen(false)
            select()
          }
        : undefined
    }
  })

  const discard = onDiscard ? (
    <Button
      variant='secondary'
      size='sm'
      disabled={discarding}
      onClick={() => setConfirmOpen(true)}
    >
      <IconArrowBackUp className='size-4' />
      {p('discard')}
    </Button>
  ) : null

  return (
    <>
      <Notice
        tone='info'
        icon={<IconClockHour4 className='size-5' />}
        title={p('title', { count })}
        description={p('description')}
        actions={
          <>
            <Button
              variant='secondary'
              size='sm'
              onClick={() => setListOpen(true)}
            >
              <IconListDetails className='size-4' />
              {p('show', { count })}
            </Button>
            {discard}
          </>
        }
      />
      <ResponsiveDialog
        open={listOpen}
        onOpenChange={setListOpen}
      >
        <ResponsiveDialogContent
          dialogClassName={comparison ? 'sm:max-w-5xl' : 'sm:max-w-3xl'}
          drawerClassName='max-h-[88dvh]'
          className='flex max-h-[85dvh] flex-col gap-4 overflow-hidden max-lg:px-5 max-lg:pb-5'
        >
          <div className='grid shrink-0 gap-2 px-1 lg:pe-9'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <ResponsiveDialogTitle>{p('title', { count })}</ResponsiveDialogTitle>
              {comparison ? (
                <SegmentedControl<'settings' | 'xml'>
                  size='sm'
                  aria-label={r('view')}
                  value={view}
                  onValueChange={setView}
                  options={[
                    { value: 'settings', label: r('settings') },
                    { value: 'xml', label: 'XML' }
                  ]}
                />
              ) : null}
            </div>
            <ResponsiveDialogDescription>{p('listDescription')}</ResponsiveDialogDescription>
            {view === 'settings' ? (
              <ChangeTally
                items={items}
                labels={labels}
              />
            ) : null}
          </div>
          {view === 'xml' && comparison ? (
            <div className='flex h-[min(62dvh,40rem)] min-h-0 flex-col'>
              <DefinitionXmlDiff
                before={comparison.before}
                after={comparison.after}
              />
            </div>
          ) : (
            <div className='scrollbar-thin grid min-h-0 content-start gap-2 overflow-y-auto pe-1 [scrollbar-gutter:stable]'>
              <ChangeList
                items={items}
                labels={{ ...labels, before: p('running'), after: p('next') }}
              />
            </div>
          )}
          {onDiscard ? (
            <div className='flex shrink-0 justify-end gap-2 border-t border-surface-border pt-3'>
              <Button
                variant='secondary'
                onClick={() => setListOpen(false)}
              >
                {p('close')}
              </Button>
              <Button
                variant='secondary'
                disabled={discarding}
                onClick={() => setConfirmOpen(true)}
              >
                <IconArrowBackUp className='size-4' />
                {p('discard')}
              </Button>
            </div>
          ) : null}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
      {onDiscard ? (
        <ConfirmMutationDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          tone='warning'
          title={p('discardTitle', { count })}
          description={unsavedEdits ? `${p('discardDescription')} ${p('discardEdits')}` : p('discardDescription')}
          confirmLabel={p('discard')}
          pending={discarding}
          pendingLabel={p('discarding')}
          onConfirm={() =>
            void onDiscard().then(done => {
              if (!done) return
              setConfirmOpen(false)
              setListOpen(false)
            })
          }
        />
      ) : null}
    </>
  )
}
