'use client'

import { useId, useState, type ReactNode } from 'react'
import { diskJobMaxSpeedMiBs } from '@rebroid/core/virtual-machines/limits'
import {
  IconArrowsMaximize,
  IconFile,
  IconGitMerge,
  IconPencil,
  IconPlayerStop,
  IconStack2,
  IconSwitchHorizontal
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { FieldValidation } from '@/components/ui/field-validation'
import { Notice } from '@/components/ui/notice'
import { NumberInput } from '@/components/ui/number-input'
import { ProgressRing } from '@/components/ui/progress-ring'
import { Skeleton } from '@/components/ui/skeleton'
import { Timeline, TimelineItem } from '@/components/ui/timeline'
import { useFailureText } from '@/hooks/use-failure-text'
import { formatBytes } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import {
  endVirtualMachineBlockJobAction,
  setVirtualMachineBlockJobSpeedAction
} from '@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { BlockJobDialog, ResizeDiskDialog } from './storage-dialogs'
import { chainOf, jobProgress, jobSpeedOf, typedNumber, typedNumberIn, type TypedNumber } from './storage-model'
import { useMachineStorage } from './use-machine-storage'
import { useStorageMutation, type StorageMutation } from './use-storage-mutation'
import type { VirtualMachineStorageDisk } from '@/shared/contracts/virtual-machines'

type Machine = { hostId: string; uuid: string }
type BlockJob = NonNullable<VirtualMachineStorageDisk['job']>

const StatTile = ({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) => (
  <div className='grid min-w-0 content-start gap-1 rounded-panel border border-surface-border/50 bg-surface-band/40 px-4 py-3'>
    <span className='text-xs text-foreground-muted'>{label}</span>
    <span className='truncate text-lg font-medium tabular-nums'>{value}</span>
    {detail ? <span className='truncate text-xs text-foreground-muted'>{detail}</span> : null}
  </div>
)

/** The files a disk reads through, the one the guest writes to first, on a rail like a stack of layers. */
const ImageChain = ({ disk }: { disk: VirtualMachineStorageDisk }) => {
  const t = useTranslations('virtualMachines.machine.storage.disks')
  const chain = chainOf(disk)
  return (
    <Timeline aria-label={t('chain')}>
      {chain.map((image, position) => (
        <TimelineItem
          key={`${image.index ?? 'top'}-${position}`}
          tone={image.top ? 'primary' : 'muted'}
          marker={image.top ? <IconPencil /> : <IconFile />}
        >
          <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1'>
            <span className='text-sm font-medium'>
              {image.top ? t('writable') : t('backing', { number: position })}
            </span>
            {image.format ? <Badge variant='neutral'>{image.format}</Badge> : null}
          </div>
          <div className='flex min-w-0 items-center gap-1'>
            <span
              className='min-w-0 truncate font-mono text-xs text-foreground-muted'
              title={image.text ?? undefined}
            >
              {image.text ?? t('unknownSource')}
            </span>
            {image.text ? (
              <CopyButton
                value={image.text}
                iconOnly
              />
            ) : null}
          </div>
        </TimelineItem>
      ))}
    </Timeline>
  )
}

/** A running disk job: a ring with how far it is, its speed limit, and how to end it. */
const JobCard = ({
  machine,
  disk,
  job,
  mutation
}: {
  machine: Machine
  disk: VirtualMachineStorageDisk
  job: BlockJob
  mutation: StorageMutation
}) => {
  const t = useTranslations('virtualMachines.machine.storage.jobs')
  const tStorage = useTranslations('virtualMachines.machine.storage')
  const speedErrorId = useId()
  const [speed, setSpeed] = useState<TypedNumber | null>(null)
  const [speedInvalid, setSpeedInvalid] = useState(false)
  const progress = jobProgress(job)
  const shownSpeed = speed ?? typedNumber(job.bandwidthMiBs ? `${job.bandwidthMiBs}` : '')
  const amount =
    progress === null ? t('starting') : t('progress', { done: formatBytes(job.current), total: formatBytes(job.end) })
  const end = (pivot: boolean) =>
    mutation.run(
      () => endVirtualMachineBlockJobAction({ hostId: machine.hostId, uuid: machine.uuid, disk: disk.target, pivot }),
      () => t(pivot ? 'pivoted' : 'ended', { disk: disk.target }),
      { failed: t(pivot ? 'pivotFailed' : 'endFailed') }
    )
  const applySpeed = async () => {
    const value = jobSpeedOf(shownSpeed)
    setSpeedInvalid(value === null)
    if (value === null) return
    const ok = await mutation.run(
      () =>
        setVirtualMachineBlockJobSpeedAction({
          hostId: machine.hostId,
          uuid: machine.uuid,
          disk: disk.target,
          bandwidthMiBs: value
        }),
      () => t('speedSet', { disk: disk.target }),
      { failed: t('speedFailed') }
    )
    if (ok) setSpeed(null)
  }
  return (
    <div
      className={cn(
        'grid gap-4 rounded-panel border p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center',
        job.ready ? 'border-success/35 bg-success/6' : 'border-primary/30 bg-primary/5'
      )}
    >
      <ProgressRing
        value={progress}
        tone={job.ready ? 'success' : 'primary'}
        label={t(`kinds.${job.kind}`)}
        valueText={amount}
      />
      <div className='grid min-w-0 gap-1'>
        <p className='flex flex-wrap items-center gap-2 text-sm font-medium'>
          <IconGitMerge className='size-4' />
          {t(`kinds.${job.kind}`)}
          {job.ready ? <Badge variant='success'>{t('ready')}</Badge> : null}
        </p>
        <p className='text-xs text-foreground-muted tabular-nums'>{amount}</p>
        {job.ready ? <p className='text-xs text-foreground-muted'>{t('readyHint')}</p> : null}
        <form
          noValidate
          className='mt-1 flex items-center gap-2'
          onSubmit={event => {
            event.preventDefault()
            void applySpeed()
          }}
        >
          <NumberInput
            aria-label={t('speed')}
            unit='MiB/s'
            min={0}
            max={diskJobMaxSpeedMiBs}
            aria-invalid={speedInvalid || undefined}
            aria-describedby={speedInvalid ? speedErrorId : undefined}
            placeholder={t('unlimited')}
            className='w-36'
            disabled={mutation.pending}
            value={shownSpeed.text}
            onInput={event => {
              setSpeed(typedNumberIn(event.currentTarget))
              setSpeedInvalid(false)
              mutation.clearFailure()
            }}
          />
          {speed === null ? null : (
            <Button
              type='submit'
              size='sm'
              variant='secondary'
              disabled={mutation.pending}
            >
              {t('setSpeed')}
            </Button>
          )}
        </form>
        {speedInvalid ? (
          <FieldValidation
            id={speedErrorId}
            error={tStorage('speedInvalid', { max: diskJobMaxSpeedMiBs })}
          />
        ) : null}
      </div>
      <div className='flex flex-wrap gap-2 sm:flex-col sm:items-stretch'>
        {job.ready ? (
          <Button
            size='sm'
            disabled={mutation.pending}
            onClick={() => void end(true)}
          >
            <IconSwitchHorizontal className='size-4' />
            {t('pivot')}
          </Button>
        ) : null}
        <Button
          size='sm'
          variant='ghost'
          disabled={mutation.pending}
          onClick={() => void end(false)}
        >
          <IconPlayerStop className='size-4' />
          {job.ready ? t('keepOriginal') : t('cancel')}
        </Button>
      </div>
    </div>
  )
}

/**
 * A disk's storage in its hardware details: how large it is to the guest and on the host, the files it reads
 * through, and any job on it. A running machine's disk can be grown or given a job from here.
 */
export const DiskStoragePanel = ({
  machine,
  target,
  running
}: {
  machine: Machine
  target: string
  running: boolean
}) => {
  const t = useTranslations('virtualMachines.machine.storage.disks')
  const failureText = useFailureText()
  const query = useMachineStorage(machine.hostId, machine.uuid)
  const mutation = useStorageMutation(machine.hostId, machine.uuid)
  const inline = useStorageMutation(machine.hostId, machine.uuid)
  const [dialog, setDialog] = useState<{ kind: 'resize' | 'job'; open: boolean } | null>(null)
  const disk = query.data?.disks.find(item => item.target === target)
  const open = (kind: 'resize' | 'job') => {
    mutation.clearFailure()
    setDialog({ kind, open: true })
  }
  const close = (next: boolean) => {
    if (!next) setDialog(current => (current ? { ...current, open: false } : null))
  }
  let body: ReactNode
  if (query.isPending) {
    body = (
      <SettingsBlock className='grid gap-3'>
        <div className='grid gap-3 sm:grid-cols-3'>
          <Skeleton className='h-20' />
          <Skeleton className='h-20' />
          <Skeleton className='h-20' />
        </div>
        <Skeleton className='h-16' />
      </SettingsBlock>
    )
  } else if (!disk) {
    body = (
      <SettingsBlock>
        <Notice
          tone='warning'
          title={t('unavailable')}
          description={query.error ? failureText.message(query.error) : undefined}
          retry={{ onRetry: () => void query.refetch(), pending: query.isFetching }}
        />
      </SettingsBlock>
    )
  } else {
    const onHost = disk.physicalBytes ?? disk.allocationBytes
    const backings = disk.backingChain.length
    body = (
      <SettingsBlock className='grid gap-5'>
        <div className='grid gap-3 sm:grid-cols-3'>
          <StatTile
            label={t('guestSize')}
            value={disk.capacityBytes === null ? '—' : formatBytes(disk.capacityBytes)}
            detail={t('guestSizeHint')}
          />
          <StatTile
            label={t('fileSize')}
            value={onHost === null ? '—' : formatBytes(onHost)}
            detail={t('fileSizeHint')}
          />
          <StatTile
            label={t('layers')}
            value={
              <span className='inline-flex items-center gap-2'>
                <IconStack2 className='size-4 text-foreground-muted' />
                {backings + 1}
              </span>
            }
            detail={backings ? t('layersHint', { count: backings }) : t('layersSingle')}
          />
        </div>
        <div className='grid gap-3'>
          <h4 className='text-xs font-medium text-foreground-muted'>{t('chain')}</h4>
          <ImageChain disk={disk} />
        </div>
        {disk.job ? (
          <JobCard
            machine={machine}
            disk={disk}
            job={disk.job}
            mutation={inline}
          />
        ) : null}
        {running ? null : <p className='text-xs text-foreground-muted'>{t('stoppedHint')}</p>}
      </SettingsBlock>
    )
  }
  const workable = disk && disk.device === 'disk' && !disk.readonly && !disk.job
  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
      actions={
        running && workable ? (
          <div className='flex flex-wrap gap-2'>
            <Button
              size='sm'
              variant='secondary'
              onClick={() => open('resize')}
            >
              <IconArrowsMaximize className='size-4' />
              {t('resize')}
            </Button>
            <Button
              size='sm'
              variant='secondary'
              onClick={() => open('job')}
            >
              <IconGitMerge className='size-4' />
              {t('startJob')}
            </Button>
          </div>
        ) : null
      }
    >
      {body}
      {disk ? (
        <>
          <ResizeDiskDialog
            machine={machine}
            mutation={mutation}
            disk={disk}
            open={dialog?.kind === 'resize' && dialog.open}
            onOpenChange={close}
          />
          <BlockJobDialog
            machine={machine}
            mutation={mutation}
            disk={disk}
            open={dialog?.kind === 'job' && dialog.open}
            onOpenChange={close}
          />
        </>
      ) : null}
    </SettingsSection>
  )
}
