'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { ResourceListPicker } from '@/shared/ui/resource-picker/resource-list-picker'
import { ResourcePicker } from '@/shared/ui/resource-picker/resource-picker'
import { isBinding } from '@/shared/ui/resource-picker/use-workflow-resources'
import { useFormState } from './form-context'
import { fieldsOf, isRecord, type Path } from './management-schema'
import { ChoiceControl, NumberControl, SpecialValue } from './plain-fields'
import { hostOfStep, idOfRef } from './workflow-objects'
import type { ManagedRef } from '@rebroid/core/automation/management/action'

type Props = { path: Path; value: unknown; onChange: (next: unknown) => void; required: boolean }
type Volume = { poolUuid: string; volume: string }

const gib = 2 ** 30
const size = { unit: 'gib', scale: gib, step: 1 } as const
const bytes = { type: 'integer', minimum: 1 }

/** Where the lists of storage come from: the host that the step is about. */
const useHost = () => {
  const { command, values } = useFormState()
  return hostOfStep(fieldsOf(command) ?? {}, values)
}

const volumeOf = (value: unknown): Volume | undefined =>
  isRecord(value) && typeof value.poolUuid === 'string' && typeof value.volume === 'string'
    ? { poolUuid: value.poolUuid, volume: value.volume }
    : undefined

/** A picker names a volume by its pool and its name in one. */
const refOfVolume = (value: unknown, hostId: string | undefined): ManagedRef | undefined => {
  const volume = volumeOf(value)
  return volume && { id: `${volume.poolUuid}/${volume.volume}`, label: volume.volume, ...(hostId && { hostId }) }
}

const volumeOfRef = (ref: ManagedRef): Volume => {
  const id = idOfRef(ref) ?? ''
  const slash = id.indexOf('/')
  return { poolUuid: id.slice(0, slash), volume: id.slice(slash + 1) }
}

function VolumePicker({
  label,
  description,
  value,
  none,
  required,
  onChange
}: {
  label: string
  description?: string
  value: unknown
  none?: { label: string; onClear: () => void }
  required?: boolean
  onChange: (next: Volume) => void
}) {
  const { command } = useFormState()
  const hostId = useHost()
  return (
    <FormField
      layout='vertical'
      label={label}
      description={description}
      required={required}
    >
      <ResourcePicker
        kind='storage-volume'
        uses={command.uses}
        hostId={hostId}
        value={refOfVolume(value, hostId)}
        fromWorkflow={[]}
        none={none}
        onChange={next => {
          if (!isBinding(next)) onChange(volumeOfRef(next))
        }}
      />
    </FormField>
  )
}

/** The disc that a new machine starts from. */
export function DiscField({ path, value, onChange }: Props) {
  const { command, text } = useFormState()
  return (
    <VolumePicker
      label={text.field(command.uses, path) ?? ''}
      description={text.help(command.uses, path)}
      value={value}
      none={{ label: text.none(command.uses, path), onClear: () => onChange(null) }}
      onChange={onChange}
    />
  )
}

const diskSources = ['new', 'clone', 'existing'] as const
type DiskSource = (typeof diskSources)[number]

const firstDisk = (source: DiskSource | undefined, poolUuid: unknown) => {
  const pool = typeof poolUuid === 'string' ? { poolUuid } : {}
  switch (source) {
    case 'new':
      return { kind: source, ...pool, sizeBytes: 20 * gib, format: 'qcow2' }
    case 'clone':
      return { kind: source, ...pool, mode: 'copy', sizeBytes: null }
    case 'existing':
      return { kind: source }
    default:
      return null
  }
}

/** The disk of a new machine: an empty one, a copy of an image, or one that is there. */
export function DiskField({ path, value, onChange, required }: Props) {
  const t = useTranslations('managementSteps.form')
  const { command, text } = useFormState()
  const hostId = useHost()
  const disk = isRecord(value) ? value : undefined
  const source = diskSources.find(item => item === disk?.kind)
  const sourceLabels = { new: t('diskNew'), clone: t('diskClone'), existing: t('diskExisting') }
  const patch = (change: Readonly<Record<string, unknown>>) => onChange({ ...disk, ...change })
  const pool = typeof disk?.poolUuid === 'string' ? { id: disk.poolUuid, ...(hostId && { hostId }) } : undefined
  return (
    <div
      role='group'
      aria-label={text.field(command.uses, path)}
      data-wide
      className='grid min-w-0 gap-4'
    >
      <FormField
        layout='vertical'
        label={text.field(command.uses, path) ?? t('diskSource')}
        description={text.help(command.uses, path)}
        required={required}
      >
        <ChoiceControl
          choices={[
            ...diskSources.map(item => ({ value: item, label: sourceLabels[item] })),
            { value: 'none', label: text.none(command.uses, path) }
          ]}
          value={value === null ? 'none' : source}
          placeholder={t('diskSource')}
          onChange={next =>
            onChange(
              firstDisk(
                diskSources.find(item => item === next),
                disk?.poolUuid
              )
            )
          }
        />
      </FormField>
      {source === 'existing' ? (
        <VolumePicker
          required
          label={t('diskVolume')}
          value={disk}
          onChange={volume => patch(volume)}
        />
      ) : null}
      {source === 'clone' ? (
        <>
          <VolumePicker
            required
            label={t('diskImage')}
            value={disk?.from}
            onChange={from => patch({ from, poolUuid: disk?.poolUuid ?? from.poolUuid })}
          />
          <FormField
            layout='vertical'
            label={t('diskMode')}
          >
            <ChoiceControl
              choices={[
                { value: 'copy', label: t('diskCopy') },
                { value: 'linked', label: t('diskLinked') }
              ]}
              value={typeof disk?.mode === 'string' ? disk.mode : undefined}
              onChange={mode => patch({ mode })}
            />
          </FormField>
        </>
      ) : null}
      {source === 'new' || source === 'clone' ? (
        <>
          <FormField
            layout='vertical'
            label={t('diskPool')}
            required
          >
            <ResourcePicker
              kind='storage-pool'
              uses={command.uses}
              hostId={hostId}
              value={pool}
              fromWorkflow={[]}
              onChange={next => {
                if (!isBinding(next)) patch({ poolUuid: idOfRef(next) })
              }}
            />
          </FormField>
          <div className='grid gap-2'>
            <FormField
              layout='vertical'
              label={t('diskSize')}
              required={source === 'new'}
            >
              <NumberControl
                value={disk?.sizeBytes}
                schema={bytes}
                amount={size}
                onChange={sizeBytes => patch({ sizeBytes: sizeBytes ?? (source === 'clone' ? null : undefined) })}
              />
            </FormField>
            {source === 'clone' ? (
              <SpecialValue
                label={t('diskSizeAsImage')}
                checked={disk?.sizeBytes === null}
                onChange={checked => patch({ sizeBytes: checked ? null : 20 * gib })}
              />
            ) : null}
          </div>
        </>
      ) : null}
      {source === 'new' ? (
        <FormField
          layout='vertical'
          label={text.field(command.uses, [...path, 'format']) ?? ''}
        >
          <ChoiceControl
            choices={['qcow2', 'raw'].map(format => ({
              value: format,
              label: text.option(command.uses, [...path, 'format'], format) ?? format
            }))}
            value={typeof disk?.format === 'string' ? disk.format : undefined}
            onChange={format => patch({ format })}
          />
        </FormField>
      ) : null}
    </div>
  )
}

/** Which disks go with a machine. Left out, nothing says so, and the step uses its own default. */
export function DeletedDisksField({ path, value, onChange, required }: Props) {
  const t = useTranslations('managementSteps.form')
  const { command, text } = useFormState()
  const hostId = useHost()
  const volumes: readonly unknown[] | undefined = Array.isArray(value) ? value : undefined
  const choice = () => {
    if (value === 'own') return 'own'
    if (!volumes) return undefined
    return volumes.length === 0 ? 'keep' : 'chosen'
  }
  const refs = volumes?.flatMap(volume => refOfVolume(volume, hostId) ?? []) ?? []
  const current = choice()
  return (
    <div className='grid min-w-0 gap-3'>
      <FormField
        layout='vertical'
        label={text.field(command.uses, path) ?? ''}
        description={current === 'own' ? t('disksOwnHint') : undefined}
        required={required}
      >
        <ChoiceControl
          choices={[
            { value: 'keep', label: t('disksKeep') },
            { value: 'own', label: t('disksOwn') },
            ...(current === 'chosen' ? [{ value: 'chosen', label: t('disksChosen') }] : [])
          ]}
          value={current}
          placeholder={t('notSet')}
          onChange={next => {
            if (next === 'own') onChange('own')
            if (next === 'keep') onChange([])
          }}
        />
      </FormField>
      {current === 'keep' || current === 'chosen' ? (
        <ResourceListPicker
          kind='storage-volume'
          uses={command.uses}
          hostId={hostId}
          value={refs}
          fromWorkflow={[]}
          wholeLists={[]}
          onChange={next =>
            onChange(Array.isArray(next) ? next.flatMap(ref => (isBinding(ref) ? [] : volumeOfRef(ref))) : [])
          }
        />
      ) : null}
    </div>
  )
}
