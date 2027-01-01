'use client'

import { useMemo, useState } from 'react'
import { snapshotDescriptionMaxLength, snapshotNameMaxLength } from '@rebroid/core/virtual-machines/limits'
import { IconCameraPlus, IconGitBranch, IconRestore, IconTrash } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { RowActionButton, RowActions } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import {
  createVirtualMachineSnapshotAction,
  deleteVirtualMachineSnapshotAction,
  revertVirtualMachineSnapshotAction
} from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { isVirtualMachineOff } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { virtualMachineRef } from '@/shared/model/workflows/machine-refs'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import { machineInsightsQueryKey } from '../use-machine-insights'
import {
  snapshotEntries,
  snapshotNameProblem,
  suggestedSnapshotName,
  type SnapshotEntry,
  type SnapshotKind
} from './snapshot-timeline'
import { machineSnapshotsQueryKey, useMachineSnapshots } from './use-machine-snapshots'
import type { VirtualMachineSnapshot, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

type Machine = Pick<VirtualMachineSummary, 'hostId' | 'uuid' | 'state'>

const kindVariant = {
  live: 'success',
  off: 'neutral',
  disks: 'info'
} as const satisfies Record<SnapshotKind, 'success' | 'neutral' | 'info'>

type CreateSnapshotProps = { machine: Machine; taken: ReadonlySet<string> }

const CreateSnapshotForm = ({ machine, taken, close }: CreateSnapshotProps & { close: () => void }) => {
  const t = useTranslations('virtualMachines.machine.recovery.snapshots.create')
  const queryClient = useQueryClient()
  const [name, setName] = useState<string | null>(null)
  const [description, setDescription] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const { run, pending, failure } = useAction()
  // Kept, so that the suggestion stays put while the dialog is open.
  const [suggestedAt] = useState(() => new Date())
  const shownName = name ?? suggestedSnapshotName(suggestedAt, taken)
  const problem = snapshotNameProblem(shownName.trim(), taken)

  const submit = async () => {
    setSubmitted(true)
    if (problem) return
    await run(
      async () => {
        const created = unwrapActionResult(
          await createVirtualMachineSnapshotAction({
            hostId: machine.hostId,
            uuid: machine.uuid,
            snapshot: {
              name: shownName.trim(),
              description: description.trim() || undefined
            }
          })
        )
        await queryClient.invalidateQueries({ queryKey: machineSnapshotsQueryKey(machine.hostId, machine.uuid) })
        close()
        toast({ title: t('created', { name: created.name }), variant: 'success' })
      },
      { fallback: t('failed') }
    )
  }

  return (
    <DialogForm
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      pending={pending}
      failure={failure}
      onSubmit={() => void submit()}
    >
      <FormField
        layout='vertical'
        label={t('name')}
        description={t('nameDescription')}
        required
        error={problem && (submitted || problem !== 'required') ? t(`problems.${problem}`) : undefined}
      >
        <Input
          name='name'
          maxLength={snapshotNameMaxLength}
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          className='font-mono'
          value={shownName}
          onChange={event => setName(event.target.value)}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('description')}
      >
        <Textarea
          name='description'
          rows={3}
          maxLength={snapshotDescriptionMaxLength}
          placeholder={t('descriptionPlaceholder')}
          value={description}
          onChange={event => setDescription(event.target.value)}
        />
      </FormField>
      <p className='text-xs text-foreground-muted'>{t('requirements')}</p>
    </DialogForm>
  )
}

/**
 * Takes a snapshot. It suggests a name from the time, checks it against the machine's other snapshots, and says
 * whether the guest's memory is saved too.
 */
const CreateSnapshotDialog = ({
  open,
  onOpenChange,
  ...form
}: CreateSnapshotProps & { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const t = useTranslations('virtualMachines.machine.recovery.snapshots.create')
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('title')}
      description={isVirtualMachineOff(form.machine.state) ? t('descriptionOff') : t('descriptionRunning')}
    >
      <CreateSnapshotForm
        {...form}
        close={() => onOpenChange(false)}
      />
    </FormDialog>
  )
}

const SnapshotItem = ({
  entry,
  last,
  onRevert,
  onDelete
}: {
  entry: SnapshotEntry
  last: boolean
  onRevert: (snapshot: VirtualMachineSnapshot) => void
  onDelete: (snapshot: VirtualMachineSnapshot) => void
}) => {
  const t = useTranslations('virtualMachines.machine.recovery.snapshots')
  const { snapshot, kind, branchedFrom } = entry
  const created = snapshot.createdAtMs
  return (
    <li
      data-row-actions-scope
      className='relative grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3'
    >
      <div
        aria-hidden
        className='relative flex justify-center'
      >
        {last ? null : <span className='absolute top-5 bottom-0 w-px bg-surface-border' />}
        <span
          className={cn(
            'relative mt-1.5 size-3 rounded-full border-2',
            snapshot.current ? 'border-primary bg-primary' : 'border-surface-border bg-surface'
          )}
        />
      </div>
      <div className={cn('grid min-w-0 gap-1', !last && 'pb-5')}>
        <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1'>
          <span className='truncate font-mono text-sm font-medium'>{snapshot.name}</span>
          <Badge variant={kindVariant[kind]}>{t(`kinds.${kind}`)}</Badge>
          {snapshot.current ? <Badge variant='outline'>{t('current')}</Badge> : null}
          <RowActions className='ms-auto'>
            <RowActionButton
              label={t('revert.action')}
              onClick={() => onRevert(snapshot)}
            >
              <IconRestore aria-hidden />
            </RowActionButton>
            <RowActionButton
              label={t('delete.action')}
              onClick={() => onDelete(snapshot)}
            >
              <IconTrash aria-hidden />
            </RowActionButton>
          </RowActions>
        </div>
        <p className='text-xs text-foreground-muted tabular-nums'>
          {created === null ? (
            t('createdUnknown')
          ) : (
            <DataGridTime
              value={created}
              className='text-xs'
            />
          )}
          {snapshot.disks.length > 0
            ? ` · ${t('disks', { disks: snapshot.disks.map(disk => disk.target).join(', ') })}`
            : null}
        </p>
        {snapshot.description ? <p className='text-sm [overflow-wrap:anywhere]'>{snapshot.description}</p> : null}
        {branchedFrom ? (
          <p className='flex items-center gap-1 text-xs text-foreground-muted'>
            <IconGitBranch
              aria-hidden
              className='size-3.5'
            />
            {t('branchedFrom', { name: branchedFrom })}
          </p>
        ) : null}
      </div>
    </li>
  )
}

/** The snapshots before the machine is known. It reads nothing. */
export const MachineSnapshotsLoading = () => {
  const t = useTranslations('virtualMachines.machine.recovery.snapshots')
  return (
    <Section
      surface='panel'
      title={t('title')}
      description={t('description')}
      actions={
        <PageBarAction
          place='section'
          icon={IconCameraPlus}
          label={t('create.short')}
          name={t('create.action')}
          disabled
        >
          <Button
            variant='secondary'
            disabled
          >
            <IconCameraPlus aria-hidden />
            {t('create.action')}
          </Button>
        </PageBarAction>
      }
    >
      <Skeleton className='h-24' />
    </Section>
  )
}

/**
 * The machine's snapshots as a timeline, newest first, with the one it runs from marked. Administrators take, revert
 * and delete them; each change goes through the machine's change queue and shows in its activity.
 */
export const MachineSnapshotsSection = ({ machine }: { machine: Machine }) => {
  const t = useTranslations('virtualMachines.machine.recovery.snapshots')
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const query = useMachineSnapshots(machine.hostId, machine.uuid)
  const entries = useMemo(() => snapshotEntries(query.data ?? []), [query.data])
  const taken = useMemo(() => new Set(entries.map(entry => entry.snapshot.name)), [entries])
  const [creating, setCreating] = useState(false)
  const [reverting, setReverting] = useState<VirtualMachineSnapshot | null>(null)
  const [deleting, setDeleting] = useState<VirtualMachineSnapshot | null>(null)
  const { run, pending, failure, clearFailure } = useAction()

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: machineSnapshotsQueryKey(machine.hostId, machine.uuid) }),
      queryClient.invalidateQueries({ queryKey: machineInsightsQueryKey(machine.hostId, machine.uuid) })
    ])

  const revert = (snapshot: VirtualMachineSnapshot) =>
    run(async () => {
      unwrapActionResult(
        await revertVirtualMachineSnapshotAction({ hostId: machine.hostId, uuid: machine.uuid, name: snapshot.name })
      )
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: virtualMachineListQueryKey })])
      setReverting(null)
      toast({ title: t('revert.done', { name: snapshot.name }), variant: 'success' })
    })

  const remove = (snapshot: VirtualMachineSnapshot) =>
    run(async () => {
      unwrapActionResult(
        await deleteVirtualMachineSnapshotAction({ hostId: machine.hostId, uuid: machine.uuid, name: snapshot.name })
      )
      await refresh()
      setDeleting(null)
      toast({ title: t('delete.done', { name: snapshot.name }), variant: 'success' })
    })

  const revertTarget = reverting ? snapshotEntries([reverting])[0] : null

  return (
    <Section
      surface='panel'
      title={t('title')}
      description={t('description')}
      actions={
        <PageBarAction
          place='section'
          icon={IconCameraPlus}
          label={t('create.short')}
          name={t('create.action')}
          disabled={!query.data}
          onClick={() => setCreating(true)}
        >
          <Button
            variant='secondary'
            disabled={!query.data}
            onClick={() => setCreating(true)}
          >
            <IconCameraPlus aria-hidden />
            {t('create.action')}
          </Button>
        </PageBarAction>
      }
    >
      {query.isPending ? <Skeleton className='h-24' /> : null}
      {query.isError ? (
        <Notice
          tone='warning'
          title={t('unavailable')}
          description={failureText.message(query.error)}
        />
      ) : null}
      {query.data && entries.length === 0 ? <p className='text-sm text-foreground-muted'>{t('empty')}</p> : null}
      {entries.length > 0 ? (
        <ol className='grid'>
          {entries.map((entry, index) => (
            <SnapshotItem
              key={entry.snapshot.name}
              entry={entry}
              last={index === entries.length - 1}
              onRevert={snapshot => {
                clearFailure()
                setReverting(snapshot)
              }}
              onDelete={snapshot => {
                clearFailure()
                setDeleting(snapshot)
              }}
            />
          ))}
        </ol>
      ) : null}
      <CreateSnapshotDialog
        machine={machine}
        taken={taken}
        open={creating}
        onOpenChange={setCreating}
      />
      <ConfirmMutationDialog
        open={reverting !== null}
        tone='warning'
        title={t('revert.title', { name: reverting?.name ?? '' })}
        description={
          <RunAwareDescription machines={[virtualMachineRef(machine)]}>
            {t(`revert.description.${revertTarget?.kind ?? 'off'}`)}
          </RunAwareDescription>
        }
        confirmLabel={t('revert.confirm')}
        pendingLabel={t('revert.pending')}
        pending={pending}
        error={failure?.message}
        onConfirm={() => {
          if (reverting) void revert(reverting)
        }}
        onOpenChange={open => {
          if (!open) setReverting(null)
        }}
      />
      <ConfirmMutationDialog
        open={deleting !== null}
        title={t('delete.title', { name: deleting?.name ?? '' })}
        description={deleting?.current ? t('delete.descriptionCurrent') : t('delete.description')}
        confirmLabel={t('delete.confirm')}
        pendingLabel={t('delete.pending')}
        pending={pending}
        error={failure?.message}
        onConfirm={() => {
          if (deleting) void remove(deleting)
        }}
        onOpenChange={open => {
          if (!open) setDeleting(null)
        }}
      />
    </Section>
  )
}
