'use client'

import { useState } from 'react'
import { diskJobMaxSpeedMiBs, isHostFilePath, isHostWritePath } from '@rebroid/core/virtual-machines/limits'
import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { NumberInput } from '@/components/ui/number-input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useFailureText } from '@/hooks/use-failure-text'
import { formatBytes } from '@/lib/format-bytes'
import {
  beginVirtualMachineBackupAction,
  createVirtualMachineCheckpointAction,
  resizeVirtualMachineDiskAction,
  startVirtualMachineBlockJobAction
} from '@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions'
import { StorageDialog } from './storage-dialog'
import {
  addressableBackings,
  bytesFromGiB,
  checkpointNameProblem,
  commitBases,
  gibText,
  jobSpeedOf,
  resizeProblem,
  suggestedCheckpointName,
  typedNumber,
  typedNumberIn
} from './storage-model'
import type { StorageMutation } from './use-storage-mutation'
import type {
  VirtualMachineBlockJobRequest,
  VirtualMachineStorageDisk,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'

type Machine = Pick<VirtualMachineSummary, 'hostId' | 'uuid'>
type DialogProps = { machine: Machine; mutation: StorageMutation; open: boolean; onOpenChange: (open: boolean) => void }

/** Grows a disk while the machine runs. The guest still has to grow its partition and filesystem. */
export const ResizeDiskDialog = ({
  machine,
  mutation,
  open,
  onOpenChange,
  disk
}: DialogProps & { disk: VirtualMachineStorageDisk | null }) => {
  const t = useTranslations('virtualMachines.machine.storage.resize')
  const failureText = useFailureText()
  const [text, setText] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const capacity = disk?.capacityBytes ?? null
  const shown = text ?? (capacity === null ? '' : gibText(capacity))
  const bytes = bytesFromGiB(shown)
  const problem = resizeProblem(bytes, capacity)
  const submit = async () => {
    setSubmitted(true)
    if (!disk || problem || bytes === null) return
    const ok = await mutation.run(
      () => resizeVirtualMachineDiskAction(machine.hostId, machine.uuid, disk.target, bytes),
      () => t('done', { disk: disk.target, size: formatBytes(bytes) })
    )
    if (ok) onOpenChange(false)
  }
  return (
    <StorageDialog
      open={open}
      onOpenChange={onOpenChange}
      onClosed={() => {
        setText(null)
        setSubmitted(false)
        mutation.clearFailure()
      }}
      title={t('title', { disk: disk?.target ?? '' })}
      description={t('description')}
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      pending={mutation.pending}
      error={mutation.failure ? failureText.message(mutation.failure, t('failed')) : undefined}
      onSubmit={() => void submit()}
    >
      <FormField
        layout='vertical'
        label={t('size')}
        description={capacity === null ? undefined : t('current', { size: formatBytes(capacity) })}
        error={problem && submitted ? t(`problems.${problem}`) : undefined}
      >
        <NumberInput
          unit='GiB'
          inputMode='decimal'
          value={shown}
          onChange={event => setText(event.target.value)}
        />
      </FormField>
    </StorageDialog>
  )
}

type JobKind = 'flatten' | 'commit' | 'copy'
const jobKinds: JobKind[] = ['flatten', 'commit', 'copy']
/** The select value for "the whole chain", "the active image" and "the image directly below". */
const NONE = 'none'

/**
 * Starts a disk job: flatten pulls backing images into the active one, commit merges images down into a backing
 * image, copy mirrors the disk to a new file. Commit of the active image and copy wait for a switch-over.
 */
export const BlockJobDialog = ({
  machine,
  mutation,
  open,
  onOpenChange,
  disk
}: DialogProps & { disk: VirtualMachineStorageDisk | null }) => {
  const t = useTranslations('virtualMachines.machine.storage.job')
  const tStorage = useTranslations('virtualMachines.machine.storage')
  const errors = useTranslations('errors.orchestrator')
  const failureText = useFailureText()
  const backings = disk ? addressableBackings(disk) : []
  const [kind, setKind] = useState<JobKind>(backings.length ? 'flatten' : 'copy')
  const [base, setBase] = useState(NONE)
  const [top, setTop] = useState(NONE)
  const [path, setPath] = useState('')
  const [format, setFormat] = useState<'qcow2' | 'raw'>('qcow2')
  const [shallow, setShallow] = useState(false)
  const [reuse, setReuse] = useState(false)
  const [speed, setSpeed] = useState(typedNumber())
  const [submitted, setSubmitted] = useState(false)
  /** The chain the images were chosen from: libvirt can give their numbers to others later. */
  const [chosenFrom, setChosenFrom] = useState<string | null>(null)
  const [chainChanged, setChainChanged] = useState(false)
  const topIndex = top === NONE ? null : Number(top)
  const bases = disk ? commitBases(disk, topIndex) : null
  const into = base === NONE ? bases?.next : bases?.images.find(image => `${image.index}` === base)?.index
  const chooseImages = (chosen: { top?: string; base?: string }) => {
    setTop(chosen.top ?? NONE)
    setBase(chosen.base ?? NONE)
    setChosenFrom(disk?.chainRevision ?? null)
    setChainChanged(false)
  }
  const pathProblem = kind === 'copy' && !isHostFilePath(path.trim())
  const speedMiBs = jobSpeedOf(speed)
  const commitProblem = kind === 'commit' && typeof into !== 'number'
  const request = ({ chainRevision }: VirtualMachineStorageDisk): VirtualMachineBlockJobRequest => {
    const bandwidthMiBs = speedMiBs || undefined
    if (kind === 'flatten') {
      return base === NONE
        ? { kind: 'pull', bandwidthMiBs }
        : { kind: 'rebase', base: Number(base), expectedChainRevision: chainRevision, bandwidthMiBs }
    }
    if (kind === 'commit') {
      return {
        kind: 'commit',
        active: topIndex === null,
        ...(topIndex === null ? {} : { top: topIndex }),
        base: into,
        expectedChainRevision: chainRevision,
        bandwidthMiBs
      }
    }
    return {
      kind: 'copy',
      destination: { path: path.trim(), format },
      shallow,
      reuseExternal: reuse,
      bandwidthMiBs
    }
  }
  const submit = async () => {
    setSubmitted(true)
    if (!disk) return
    if (kind !== 'copy' && chosenFrom !== null && chosenFrom !== disk.chainRevision) {
      chooseImages({})
      setChainChanged(true)
      return
    }
    setChainChanged(false)
    if (pathProblem || commitProblem || speedMiBs === null) return
    const ok = await mutation.run(
      () => startVirtualMachineBlockJobAction(machine.hostId, machine.uuid, disk.target, request(disk)),
      () => t('done', { disk: disk.target })
    )
    if (ok) onOpenChange(false)
  }
  const imageLabel = (image: { index: number; text: string | null }) =>
    image.text ?? t('backing', { index: image.index })
  const failed = mutation.failure ? failureText.message(mutation.failure, t('failed')) : undefined
  let intoError: string | undefined
  if (commitProblem) intoError = bases?.images.length ? t('chooseBase') : t('noBase')
  return (
    <StorageDialog
      wide
      open={open}
      onOpenChange={onOpenChange}
      onClosed={() => {
        setKind(backings.length ? 'flatten' : 'copy')
        setBase(NONE)
        setTop(NONE)
        setChosenFrom(null)
        setChainChanged(false)
        setPath('')
        setFormat('qcow2')
        setShallow(false)
        setReuse(false)
        setSpeed(typedNumber())
        setSubmitted(false)
        mutation.clearFailure()
      }}
      title={t('title', { disk: disk?.target ?? '' })}
      description={t(`kinds.${kind}.description`)}
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      pending={mutation.pending}
      error={chainChanged ? errors('disk_chain_changed') : failed}
      onSubmit={() => void submit()}
    >
      <SegmentedControl
        aria-label={t('kind')}
        value={kind}
        options={jobKinds.map(value => ({
          value,
          label: t(`kinds.${value}.label`),
          disabled: value !== 'copy' && backings.length === 0
        }))}
        onValueChange={value => {
          setKind(value)
          chooseImages({})
        }}
      />
      {kind === 'flatten' ? (
        <FormField
          layout='vertical'
          label={t('keepBelow')}
          description={t('keepBelowHint')}
        >
          <Select
            value={base}
            onValueChange={value => chooseImages({ base: value })}
          >
            <SelectTrigger className='w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t('wholeChain')}</SelectItem>
              {backings.map(image => (
                <SelectItem
                  key={image.index}
                  value={`${image.index}`}
                >
                  {imageLabel(image)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      ) : null}
      {kind === 'commit' ? (
        <>
          <FormField
            layout='vertical'
            label={t('from')}
            description={topIndex === null ? t('fromActiveHint') : t('fromBackingHint')}
          >
            <Select
              value={top}
              onValueChange={value => chooseImages({ top: value })}
            >
              <SelectTrigger className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t('activeImage')}</SelectItem>
                {backings.slice(0, -1).map(image => (
                  <SelectItem
                    key={image.index}
                    value={`${image.index}`}
                  >
                    {imageLabel(image)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField
            layout='vertical'
            label={t('into')}
            error={intoError}
          >
            <Select
              value={commitProblem ? '' : base}
              onValueChange={value => chooseImages({ top, base: value })}
            >
              <SelectTrigger className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {bases?.images.map(image => (
                  <SelectItem
                    key={image.index}
                    value={image.index === bases.next ? NONE : `${image.index}`}
                  >
                    {image.index === bases.next ? t('nextBelow', { image: imageLabel(image) }) : imageLabel(image)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        </>
      ) : null}
      {kind === 'copy' ? (
        <>
          <FormField
            layout='vertical'
            label={t('destination')}
            description={t('destinationHint')}
            required
            error={pathProblem && submitted ? t('destinationInvalid') : undefined}
          >
            <Input
              className='font-mono'
              spellCheck={false}
              autoComplete='off'
              placeholder={t('destinationPlaceholder')}
              value={path}
              onChange={event => setPath(event.target.value)}
            />
          </FormField>
          <div className='grid gap-3 sm:grid-cols-2'>
            <FormField
              layout='vertical'
              label={t('format')}
            >
              <SegmentedControl
                size='sm'
                aria-label={t('format')}
                value={format}
                options={[
                  { value: 'qcow2', label: 'qcow2' },
                  { value: 'raw', label: 'raw' }
                ]}
                onValueChange={setFormat}
              />
            </FormField>
            <div className='grid content-end gap-2'>
              <label className='flex items-center gap-2 text-sm'>
                <Switch
                  checked={shallow}
                  onCheckedChange={setShallow}
                />
                {t('shallow')}
              </label>
              <label className='flex items-center gap-2 text-sm'>
                <Switch
                  checked={reuse}
                  onCheckedChange={setReuse}
                />
                {t('reuse')}
              </label>
            </div>
          </div>
        </>
      ) : null}
      <FormField
        layout='vertical'
        label={t('speed')}
        description={t('speedHint')}
        error={speedMiBs === null && submitted ? tStorage('speedInvalid', { max: diskJobMaxSpeedMiBs }) : undefined}
      >
        <NumberInput
          unit='MiB/s'
          min={0}
          max={diskJobMaxSpeedMiBs}
          placeholder={t('unlimited')}
          className='w-40'
          value={speed.text}
          onInput={event => setSpeed(typedNumberIn(event.currentTarget))}
        />
      </FormField>
    </StorageDialog>
  )
}

/** Disks to include, as checkboxes; every disk starts included. */
const DiskChoices = ({
  disks,
  excluded,
  onChange,
  label
}: {
  disks: VirtualMachineStorageDisk[]
  excluded: ReadonlySet<string>
  onChange: (excluded: Set<string>) => void
  label: string
}) => (
  <fieldset className='grid gap-2'>
    <legend className='mb-2 text-sm font-medium'>{label}</legend>
    <div className='flex flex-wrap gap-x-5 gap-y-2'>
      {disks.map(disk => (
        <label
          key={disk.target}
          className='flex items-center gap-2 text-sm'
        >
          <Checkbox
            checked={!excluded.has(disk.target)}
            onCheckedChange={checked => {
              const next = new Set(excluded)
              if (checked) next.delete(disk.target)
              else next.add(disk.target)
              onChange(next)
            }}
          />
          <span className='font-mono'>{disk.target}</span>
          {disk.capacityBytes === null ? null : (
            <span className='text-xs text-foreground-muted'>{formatBytes(disk.capacityBytes)}</span>
          )}
        </label>
      ))}
    </div>
  </fieldset>
)

/** Marks this point in time on chosen disks, so a later backup copies only what changed after it. */
export const CheckpointDialog = ({
  machine,
  mutation,
  open,
  onOpenChange,
  disks,
  taken,
  running
}: DialogProps & { disks: VirtualMachineStorageDisk[]; taken: ReadonlySet<string>; running: boolean }) => {
  const t = useTranslations('virtualMachines.machine.storage.checkpoints.create')
  const failureText = useFailureText()
  const [suggestedAt, setSuggestedAt] = useState(() => new Date())
  const [name, setName] = useState<string | null>(null)
  const [description, setDescription] = useState('')
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [quiesce, setQuiesce] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const shownName = name ?? suggestedCheckpointName(suggestedAt, taken)
  const problem = checkpointNameProblem(shownName.trim(), taken)
  const noDisks = disks.every(disk => excluded.has(disk.target))
  const submit = async () => {
    setSubmitted(true)
    if (problem || noDisks) return
    const ok = await mutation.run(
      () =>
        createVirtualMachineCheckpointAction(machine.hostId, machine.uuid, {
          name: shownName.trim(),
          description: description.trim() || undefined,
          disks: disks.map(disk => ({ target: disk.target, include: !excluded.has(disk.target) })),
          quiesce: running && quiesce ? true : undefined
        }),
      checkpoint => t('done', { name: checkpoint.name })
    )
    if (ok) onOpenChange(false)
  }
  return (
    <StorageDialog
      open={open}
      onOpenChange={onOpenChange}
      onClosed={() => {
        setSuggestedAt(new Date())
        setName(null)
        setDescription('')
        setExcluded(new Set())
        setQuiesce(false)
        setSubmitted(false)
        mutation.clearFailure()
      }}
      title={t('title')}
      description={t('description')}
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      pending={mutation.pending}
      error={mutation.failure ? failureText.message(mutation.failure, t('failed')) : undefined}
      onSubmit={() => void submit()}
    >
      <FormField
        layout='vertical'
        label={t('name')}
        required
        error={problem && (submitted || problem !== 'required') ? t(`problems.${problem}`) : undefined}
      >
        <Input
          className='font-mono'
          autoComplete='off'
          spellCheck={false}
          maxLength={64}
          value={shownName}
          onChange={event => setName(event.target.value)}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('notes')}
      >
        <Textarea
          rows={2}
          maxLength={1000}
          value={description}
          onChange={event => setDescription(event.target.value)}
        />
      </FormField>
      <DiskChoices
        label={t('disks')}
        disks={disks}
        excluded={excluded}
        onChange={setExcluded}
      />
      {noDisks && submitted ? <p className='text-sm text-danger'>{t('noDisks')}</p> : null}
      {running ? (
        <label className='flex items-start gap-2 text-sm'>
          <Switch
            checked={quiesce}
            onCheckedChange={setQuiesce}
          />
          <span className='grid gap-0.5'>
            {t('quiesce')}
            <span className='text-xs text-foreground-muted'>{t('quiesceHint')}</span>
          </span>
        </label>
      ) : null}
    </StorageDialog>
  )
}

const FULL = 'full'

/**
 * Copies the chosen disks of the running machine into a directory on its host, as `<disk>.qcow2`. An incremental
 * backup copies only what changed since a checkpoint; a new checkpoint can be taken with it for the next one.
 */
export const BackupDialog = ({
  machine,
  mutation,
  open,
  onOpenChange,
  disks,
  checkpoints
}: DialogProps & { disks: VirtualMachineStorageDisk[]; checkpoints: string[] }) => {
  const t = useTranslations('virtualMachines.machine.storage.backup.create')
  const failureText = useFailureText()
  const [directory, setDirectory] = useState('')
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [from, setFrom] = useState(FULL)
  const [mark, setMark] = useState(true)
  const [suggestedAt, setSuggestedAt] = useState(() => new Date())
  const taken = new Set(checkpoints)
  const checkpointName = suggestedCheckpointName(suggestedAt, taken, 'backup')
  const [submitted, setSubmitted] = useState(false)
  const directoryProblem = !isHostWritePath(directory.trim())
  const noDisks = disks.every(disk => excluded.has(disk.target))
  const submit = async () => {
    setSubmitted(true)
    if (directoryProblem || noDisks) return
    const ok = await mutation.run(
      () =>
        beginVirtualMachineBackupAction(machine.hostId, machine.uuid, {
          destinationDir: directory.trim(),
          disks: disks.map(disk => ({ target: disk.target, include: !excluded.has(disk.target) })),
          incrementalFrom: from === FULL ? undefined : from,
          checkpointName: mark ? checkpointName : undefined
        }),
      () => t('started')
    )
    if (ok) onOpenChange(false)
  }
  return (
    <StorageDialog
      wide
      open={open}
      onOpenChange={onOpenChange}
      onClosed={() => {
        setExcluded(new Set())
        setFrom(FULL)
        setMark(true)
        setSuggestedAt(new Date())
        setSubmitted(false)
        mutation.clearFailure()
      }}
      title={t('title')}
      description={t('description')}
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      pending={mutation.pending}
      error={mutation.failure ? failureText.message(mutation.failure, t('failed')) : undefined}
      onSubmit={() => void submit()}
    >
      <FormField
        layout='vertical'
        label={t('directory')}
        description={t('directoryHint')}
        required
        error={directoryProblem && submitted ? t('directoryInvalid') : undefined}
      >
        <Input
          className='font-mono'
          autoComplete='off'
          spellCheck={false}
          placeholder={t('directoryPlaceholder')}
          value={directory}
          onChange={event => setDirectory(event.target.value)}
        />
      </FormField>
      <DiskChoices
        label={t('disks')}
        disks={disks}
        excluded={excluded}
        onChange={setExcluded}
      />
      {noDisks && submitted ? <p className='text-sm text-danger'>{t('noDisks')}</p> : null}
      <FormField
        layout='vertical'
        label={t('kind')}
        description={from === FULL ? t('fullHint') : t('incrementalHint', { name: from })}
      >
        <Select
          value={from}
          onValueChange={setFrom}
        >
          <SelectTrigger className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={FULL}>{t('full')}</SelectItem>
            {checkpoints.map(name => (
              <SelectItem
                key={name}
                value={name}
              >
                {t('since', { name })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <label className='flex items-start gap-2 text-sm'>
        <Switch
          checked={mark}
          onCheckedChange={setMark}
        />
        <span className='grid gap-0.5'>
          {t('mark')}
          <span className='text-xs text-foreground-muted'>{t('markHint', { name: checkpointName })}</span>
        </span>
      </label>
    </StorageDialog>
  )
}
