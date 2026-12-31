'use client'

import { useState } from 'react'
import {
  IconCloudUpload,
  IconFlag,
  IconFlagPlus,
  IconPlayerStop,
  IconSnowflake,
  IconSnowflakeOff,
  IconTrash
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import { ProgressRing } from '@/components/ui/progress-ring'
import { RowActionButton, RowActions } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Timeline, TimelineItem } from '@/components/ui/timeline'
import { useFailureText } from '@/hooks/use-failure-text'
import { formatBytes } from '@/lib/format-bytes'
import {
  abortVirtualMachineJobAction,
  deleteVirtualMachineCheckpointAction,
  setVirtualMachineFilesystemsFrozenAction
} from '@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions'
import { isVirtualMachineOff } from '@/shared/model/machines/virtual-machine-power-actions'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { StateView } from '@/shared/ui/state-view'
import { BackupDialog, CheckpointDialog } from './storage-dialogs'
import { checkpointsNewestFirst, workableDisks } from './storage-model'
import { useMachineStorage } from './use-machine-storage'
import { useStorageMutation, type StorageMutation } from './use-storage-mutation'
import type {
  VirtualMachineCheckpoint,
  VirtualMachineStorage,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'

type Machine = Pick<VirtualMachineSummary, 'hostId' | 'uuid' | 'state'>
type ChildrenMode = 'none' | 'children' | 'children-only'

/** The backup that is running: a ring with how far it is, where each disk goes, and Cancel. */
const RunningBackup = ({
  machine,
  storage,
  inline
}: {
  machine: Machine
  storage: VirtualMachineStorage
  inline: StorageMutation
}) => {
  const t = useTranslations('virtualMachines.machine.storage.backup')
  const backup = storage.backup
  if (!backup) return null
  const total = storage.job?.dataTotalBytes ?? null
  const done = storage.job?.dataProcessedBytes ?? null
  const progress = total && done !== null ? done / total : null
  const amount =
    total && done !== null ? t('progress', { done: formatBytes(done), total: formatBytes(total) }) : t('starting')
  return (
    <div className='grid gap-4 rounded-panel border border-primary/30 bg-primary/5 p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center'>
      <ProgressRing
        value={progress}
        label={t('running')}
        valueText={amount}
      />
      <div className='grid min-w-0 gap-1'>
        <p className='flex flex-wrap items-center gap-2 text-sm font-medium'>
          {backup.incremental ? t('incremental', { name: backup.incremental }) : t('full')}
          <Badge variant='info'>{t(`modes.${backup.mode}`)}</Badge>
        </p>
        <p className='text-xs text-foreground-muted tabular-nums'>{amount}</p>
        <ul className='mt-1 grid gap-0.5'>
          {backup.disks
            .filter(disk => disk.included)
            .map(disk => (
              <li
                key={disk.target}
                className='flex min-w-0 items-center gap-2 text-xs'
              >
                <span className='font-mono font-medium'>{disk.target}</span>
                <span className='truncate font-mono text-foreground-muted'>{disk.destination}</span>
              </li>
            ))}
        </ul>
      </div>
      <Button
        size='sm'
        variant='ghost'
        disabled={inline.pending}
        onClick={() =>
          void inline.run(
            () => abortVirtualMachineJobAction({ hostId: machine.hostId, uuid: machine.uuid }),
            () => t('cancelled'),
            { failed: t('cancelFailed') }
          )
        }
      >
        <IconPlayerStop className='size-4' />
        {t('cancel')}
      </Button>
    </div>
  )
}

/** Backup points, newest first, on a rail. Deleting one that later points follow asks what to do with them. */
const BackupPoints = ({
  machine,
  checkpoints,
  mutation,
  onCreate
}: {
  machine: Machine
  checkpoints: VirtualMachineCheckpoint[]
  mutation: StorageMutation
  onCreate: () => void
}) => {
  const t = useTranslations('virtualMachines.machine.storage.checkpoints')
  const [deleting, setDeleting] = useState<VirtualMachineCheckpoint | null>(null)
  const [children, setChildren] = useState<ChildrenMode>('none')
  const sorted = checkpointsNewestFirst(checkpoints)
  const hasChildren = deleting ? checkpoints.some(checkpoint => checkpoint.parent === deleting.name) : false
  const remove = async (checkpoint: VirtualMachineCheckpoint) => {
    const ok = await mutation.run(
      () =>
        deleteVirtualMachineCheckpointAction({
          hostId: machine.hostId,
          uuid: machine.uuid,
          name: checkpoint.name,
          children: hasChildren ? children : 'none'
        }),
      () => t('delete.done', { name: checkpoint.name })
    )
    if (ok) setDeleting(null)
  }
  return (
    <div className='grid gap-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='grid gap-0.5'>
          <h3 className='text-sm font-medium'>{t('title')}</h3>
          <p className='text-xs text-foreground-muted'>{t('description')}</p>
        </div>
        <Button
          size='sm'
          variant='ghost'
          onClick={onCreate}
        >
          <IconFlagPlus className='size-4' />
          {t('create.action')}
        </Button>
      </div>
      {sorted.length === 0 ? <p className='text-sm text-foreground-muted'>{t('empty')}</p> : null}
      {sorted.length > 0 ? (
        <Timeline>
          {sorted.map((checkpoint, index) => (
            <TimelineItem
              key={checkpoint.name}
              data-row-actions-scope
              tone={index === 0 ? 'primary' : 'muted'}
              marker={<IconFlag />}
            >
              <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1'>
                <span className='truncate font-mono text-sm font-medium'>{checkpoint.name}</span>
                {index === 0 ? <Badge variant='info'>{t('latest')}</Badge> : null}
                <RowActions className='ms-auto'>
                  <RowActionButton
                    label={t('delete.action')}
                    onClick={() => {
                      mutation.clearFailure()
                      setChildren('none')
                      setDeleting(checkpoint)
                    }}
                  >
                    <IconTrash aria-hidden />
                  </RowActionButton>
                </RowActions>
              </div>
              <p className='flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground-muted tabular-nums'>
                {checkpoint.createdAtMs === null ? (
                  t('createdUnknown')
                ) : (
                  <DataGridTime
                    value={checkpoint.createdAtMs}
                    className='text-xs'
                  />
                )}
                {checkpoint.disks
                  .filter(disk => disk.bitmap)
                  .map(disk => (
                    <Badge
                      key={disk.target}
                      variant='neutral'
                      className='font-mono'
                    >
                      {disk.target}
                    </Badge>
                  ))}
              </p>
              {checkpoint.description ? (
                <p className='text-sm [overflow-wrap:anywhere]'>{checkpoint.description}</p>
              ) : null}
            </TimelineItem>
          ))}
        </Timeline>
      ) : null}
      <ConfirmMutationDialog
        open={deleting !== null}
        title={t('delete.title', { name: deleting?.name ?? '' })}
        description={t('delete.description')}
        confirmLabel={t('delete.confirm')}
        pendingLabel={t('delete.pending')}
        pending={mutation.pending}
        error={mutation.failure?.message}
        onConfirm={() => {
          if (deleting) void remove(deleting)
        }}
        onOpenChange={open => {
          if (!open) setDeleting(null)
        }}
      >
        {hasChildren ? (
          <div className='grid gap-2'>
            <p className='text-sm'>{t('delete.childrenQuestion')}</p>
            <SegmentedControl
              size='sm'
              aria-label={t('delete.childrenQuestion')}
              value={children}
              options={(['none', 'children', 'children-only'] as const).map(value => ({
                value,
                label: t(`delete.children.${value}`)
              }))}
              onValueChange={setChildren}
            />
          </div>
        ) : null}
      </ConfirmMutationDialog>
    </div>
  )
}

/** Freezes the guest's filesystems for an outside copy of its disks, and thaws them again. */
const GuestFilesystems = ({
  machine,
  mutation,
  inline
}: {
  machine: Machine
  mutation: StorageMutation
  inline: StorageMutation
}) => {
  const t = useTranslations('virtualMachines.machine.storage.guest')
  const [confirming, setConfirming] = useState(false)
  const set = (frozen: boolean, through: StorageMutation) =>
    through.run(
      () => setVirtualMachineFilesystemsFrozenAction({ hostId: machine.hostId, uuid: machine.uuid, frozen }),
      result => t(frozen ? 'frozen' : 'thawed', { count: result.count }),
      // The dialog that freezes shows its own failure.
      frozen ? undefined : { failed: t('thawFailed') }
    )
  return (
    <div className='flex flex-wrap items-center justify-between gap-3 border-t border-surface-border/45 pt-4'>
      <div className='flex min-w-0 items-start gap-3'>
        <span className='grid size-8 shrink-0 place-items-center rounded-control bg-info/12 text-info'>
          <IconSnowflake className='size-4' />
        </span>
        <div className='grid gap-0.5'>
          <p className='text-sm font-medium'>{t('title')}</p>
          <p className='max-w-xl text-xs text-foreground-muted'>{t('hint')}</p>
        </div>
      </div>
      <div className='flex gap-2'>
        <Button
          size='sm'
          variant='secondary'
          disabled={mutation.pending}
          onClick={() => {
            mutation.clearFailure()
            setConfirming(true)
          }}
        >
          <IconSnowflake className='size-4' />
          {t('freeze')}
        </Button>
        <Button
          size='sm'
          variant='ghost'
          disabled={inline.pending}
          onClick={() => void set(false, inline)}
        >
          <IconSnowflakeOff className='size-4' />
          {t('thaw')}
        </Button>
      </div>
      <ConfirmMutationDialog
        open={confirming}
        tone='warning'
        title={t('confirm.title')}
        description={t('confirm.description')}
        confirmLabel={t('freeze')}
        pendingLabel={t('confirm.pending')}
        pending={mutation.pending}
        error={mutation.failure?.message}
        onConfirm={() => {
          void set(true, mutation).then(ok => {
            if (ok) setConfirming(false)
          })
        }}
        onOpenChange={setConfirming}
      />
    </div>
  )
}

/** The backups before the machine is known. It reads nothing. */
export const MachineBackupsLoading = () => {
  const t = useTranslations('virtualMachines.machine.storage.backup')
  return (
    <Section
      surface='panel'
      title={t('title')}
      description={t('description')}
    >
      <Skeleton className='h-28' />
    </Section>
  )
}

/**
 * Backups of a machine's disks into a directory on its host, with backup points so the next one copies only what
 * changed, and freezing the guest's filesystems for a consistent outside copy. Administrators, on the Recovery tab.
 */
export const MachineBackupsSection = ({ machine }: { machine: Machine }) => {
  const t = useTranslations('virtualMachines.machine.storage.backup')
  const failureText = useFailureText()
  const query = useMachineStorage(machine.hostId, machine.uuid)
  // Dialogs show their own failures. Those of actions taken in place are toasts.
  const mutation = useStorageMutation(machine.hostId, machine.uuid)
  const inline = useStorageMutation(machine.hostId, machine.uuid)
  const [dialog, setDialog] = useState<'backup' | 'checkpoint' | null>(null)
  const running = !isVirtualMachineOff(machine.state)
  const storage = query.data
  const open = (next: 'backup' | 'checkpoint') => {
    mutation.clearFailure()
    setDialog(next)
  }
  const checkpoints = storage?.checkpoints ?? null
  const idle = storage && !storage.backup
  return (
    <Section
      surface='panel'
      title={t('title')}
      description={running ? t('description') : t('descriptionStopped')}
      actions={
        idle && running ? (
          <Button onClick={() => open('backup')}>
            <IconCloudUpload aria-hidden />
            {t('create.action')}
          </Button>
        ) : null
      }
    >
      {query.isPending ? <Skeleton className='h-28' /> : null}
      {query.isError ? (
        <Notice
          tone='warning'
          title={t('unavailable')}
          description={failureText.message(query.error)}
          retry={{ onRetry: () => void query.refetch(), pending: query.isFetching }}
        />
      ) : null}
      {storage ? (
        <div className='grid gap-5'>
          <RunningBackup
            machine={machine}
            storage={storage}
            inline={inline}
          />
          {checkpoints === null ? <p className='text-sm text-foreground-muted'>{t('fullOnly')}</p> : null}
          {checkpoints !== null && checkpoints.length === 0 && !storage.backup ? (
            <StateView
              scope='section'
              kind='empty'
              artwork='files'
              title={t('emptyTitle')}
              description={running ? t('emptyDescription') : t('emptyStopped')}
              actions={
                running
                  ? [
                      {
                        label: t('create.action'),
                        icon: <IconCloudUpload className='size-4' />,
                        onClick: () => open('backup')
                      },
                      {
                        label: t('addPoint'),
                        variant: 'ghost',
                        icon: <IconFlagPlus className='size-4' />,
                        onClick: () => open('checkpoint')
                      }
                    ]
                  : undefined
              }
            />
          ) : null}
          {checkpoints !== null && checkpoints.length > 0 ? (
            <BackupPoints
              machine={machine}
              checkpoints={checkpoints}
              mutation={mutation}
              onCreate={() => open('checkpoint')}
            />
          ) : null}
          {running ? (
            <GuestFilesystems
              machine={machine}
              mutation={mutation}
              inline={inline}
            />
          ) : null}
          <BackupDialog
            machine={machine}
            mutation={mutation}
            open={dialog === 'backup'}
            onOpenChange={next => setDialog(next ? 'backup' : null)}
            disks={workableDisks(storage)}
            checkpoints={checkpointsNewestFirst(checkpoints ?? []).map(checkpoint => checkpoint.name)}
          />
          <CheckpointDialog
            machine={machine}
            mutation={mutation}
            open={dialog === 'checkpoint'}
            onOpenChange={next => setDialog(next ? 'checkpoint' : null)}
            disks={workableDisks(storage)}
            taken={new Set((checkpoints ?? []).map(checkpoint => checkpoint.name))}
            running={running}
          />
        </div>
      ) : null}
    </Section>
  )
}
