import { diskJobMaxSpeedMiBs, libvirtNamePattern } from '@rebroid/core/virtual-machines/limits'
import type { VirtualMachineStorage, VirtualMachineStorageDisk } from '@/shared/contracts/virtual-machines'

type DiskSource = NonNullable<VirtualMachineStorageDisk['source']>
type BlockJob = NonNullable<VirtualMachineStorageDisk['job']>

const GiB = 1024 ** 3
const MiB = 1024 ** 2

/** Where a disk image lives, as one line: its path, its pool volume or its network name. */
export const sourceText = (source: DiskSource | null | undefined) => {
  if (!source) return null
  if (source.path) return source.path
  if (source.pool && source.volume) return `${source.pool}/${source.volume}`
  if (source.name) return source.protocol ? `${source.protocol}://${source.name}` : source.name
  return null
}

/** One image of a disk's chain, top first: the image the guest writes to, then each image it reads through. */
export type ChainImage = {
  /** The libvirt index of a backing image, which jobs address it by; null for the top image. */
  index: number | null
  text: string | null
  format: string | null
  top: boolean
}

export const chainOf = (disk: VirtualMachineStorageDisk): ChainImage[] => [
  { index: null, text: sourceText(disk.source), format: disk.format, top: true },
  ...disk.backingChain.map(image => ({
    index: image.index,
    text: sourceText(image.source),
    format: image.format,
    top: false
  }))
]

type BackingImages = VirtualMachineStorageDisk['backingChain']

const addressable = (images: BackingImages) =>
  images.flatMap(image => (image.index === null ? [] : [{ index: image.index, text: sourceText(image.source) }]))

/** The backing images a job can name: those libvirt gave an index. */
export const addressableBackings = (disk: VirtualMachineStorageDisk) => addressable(disk.backingChain)

/**
 * The images a commit can merge into: those below `top`, or below the active image when it is null. `next` is the one
 * directly below, null when there is none or libvirt gave it no index. Only the position in the chain says what is
 * below: the indexes can be in any order.
 */
export const commitBases = ({ backingChain }: VirtualMachineStorageDisk, top: number | null) => {
  const start = top === null ? -1 : backingChain.findIndex(image => image.index === top)
  const below = top !== null && start < 0 ? [] : backingChain.slice(start + 1)
  return { next: below.at(0)?.index ?? null, images: addressable(below) }
}

/** The disks block jobs, resizes, checkpoints and backups work on: writable hard disks. */
export const workableDisks = (storage: VirtualMachineStorage) =>
  storage.disks.filter(disk => disk.device === 'disk' && !disk.readonly)

/** How far a job is, from 0 to 1; null before it knows its length. */
export const jobProgress = (job: Pick<BlockJob, 'current' | 'end'>) => (job.end > 0 ? job.current / job.end : null)

/** Whether a read shows work in progress, so it is read again soon. */
export const storageBusy = (storage: VirtualMachineStorage | undefined) =>
  Boolean(storage && (storage.job || storage.backup || storage.disks.some(disk => disk.job)))

/** A size typed in GiB as bytes, rounded to whole MiB; null when it is not a positive number. */
export const bytesFromGiB = (text: string): number | null => {
  const value = Number(text.trim().replace(',', '.'))
  if (!text.trim() || !Number.isFinite(value) || value <= 0) return null
  return Math.round((value * GiB) / MiB) * MiB
}

export const gibText = (bytes: number) => {
  const value = bytes / GiB
  return Number.isInteger(value) ? `${value}` : value.toFixed(2)
}

export type ResizeProblem = 'invalid' | 'notLarger'

export const resizeProblem = (bytes: number | null, capacity: number | null): ResizeProblem | null => {
  if (bytes === null || !Number.isSafeInteger(bytes)) return 'invalid'
  if (capacity !== null && bytes <= capacity) return 'notLarger'
  return null
}

/** The text of a number field. A field whose text is no number, such as `5-`, has the same empty value as an empty one. */
export type TypedNumber = { text: string; unreadable: boolean }

export const typedNumber = (text = ''): TypedNumber => ({ text, unreadable: false })

/**
 * Reads the field on `input`: React sends no `change` when text that is no number is typed in an empty field, since the
 * value stays empty.
 */
export const typedNumberIn = ({ value, validity }: HTMLInputElement): TypedNumber => ({
  text: value,
  unreadable: validity.badInput
})

/** A disk job's speed limit as typed, in MiB/s: 0 when empty, null when a job cannot have it. */
export const jobSpeedOf = ({ text, unreadable }: TypedNumber): number | null => {
  if (unreadable) return null
  const speed = Number(text)
  return Number.isInteger(speed) && speed >= 0 && speed <= diskJobMaxSpeedMiBs ? speed : null
}

export type CheckpointNameProblem = 'required' | 'invalid' | 'taken'

export const checkpointNameProblem = (name: string, taken: ReadonlySet<string>): CheckpointNameProblem | null => {
  if (!name) return 'required'
  if (!libvirtNamePattern.test(name)) return 'invalid'
  if (taken.has(name)) return 'taken'
  return null
}

const pad = (value: number) => `${value}`.padStart(2, '0')

/** `cp-20261221-1530`, with a counter when that name is taken. */
export const suggestedCheckpointName = (at: Date, taken: ReadonlySet<string>, prefix = 'cp') => {
  const date = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}`
  const base = `${prefix}-${date}-${pad(at.getHours())}${pad(at.getMinutes())}`
  if (!taken.has(base)) return base
  for (let counter = 2; ; counter += 1) {
    const name = `${base}-${counter}`
    if (!taken.has(name)) return name
  }
}

/** The checkpoints newest first; those with no time keep their order at the end. */
export const checkpointsNewestFirst = (checkpoints: NonNullable<VirtualMachineStorage['checkpoints']>) =>
  [...checkpoints].sort((a, b) => (b.createdAtMs ?? -Infinity) - (a.createdAtMs ?? -Infinity))
