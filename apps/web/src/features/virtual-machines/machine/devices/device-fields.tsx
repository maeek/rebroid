'use client'

import { useId, useState, type ComponentProps } from 'react'
import {
  diskVolumeBaseNameMaxLength,
  diskVolumeMaxGiB,
  diskVolumeNamePattern
} from '@rebroid/core/virtual-machines/limits'
import { useQueryClient } from '@tanstack/react-query'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { NumberInput } from '@/components/ui/number-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { useTypedText } from '@/hooks/use-typed-text'
import { formatBytes } from '@/lib/format-bytes'
import { createDiskVolumeAction } from '@/server/orchestrator/virtual-machines/actions/storage-pool-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import {
  bytesPerMebibyte,
  diskLimitFields,
  isByteLimit,
  isDiskLimitField,
  type DiskLimitField
} from '@/shared/model/virtual-machines/disk-limits'
import { definitionErrorKey } from '@/shared/model/virtual-machines/machine-definition-errors'
import { SettingsSections, SettingsSection, SettingsField, SettingsItem } from '@/shared/ui/settings/settings-layout'
import { OptionSegments } from './option-segments'
import { useDeviceSources } from './use-device-sources'
import type { DeviceFields, FieldValue } from './definition-draft'
import type { FieldKind } from './device-catalog'

type FieldSpec = {
  key: string
  control: 'text' | 'select' | 'number' | 'switch' | 'limit'
  options?: readonly string[]
  visible?: (fields: DeviceFields) => boolean
  /** Set when the device is added and fixed afterwards. */
  identity?: boolean
  /** Leaving it empty is allowed: the server picks the value. */
  automatic?: 'mac' | 'port'
}

const optionNames = ['device', 'bus', 'format', 'sourceType', 'model', 'type', 'listen'] as const
type OptionName = (typeof optionNames)[number]

const specs: Record<FieldKind, readonly FieldSpec[]> = {
  disk: [
    { key: 'device', control: 'select', options: ['disk', 'cdrom'] },
    { key: 'target', control: 'text', identity: true },
    { key: 'bus', control: 'select', options: ['virtio', 'sata', 'scsi', 'ide', 'usb'] },
    { key: 'format', control: 'select', options: ['qcow2', 'raw'], visible: fields => fields.device !== 'cdrom' },
    { key: 'sourceType', control: 'select', options: ['file', 'volume', 'none'] },
    { key: 'file', control: 'text', visible: fields => fields.sourceType === 'file' },
    { key: 'pool', control: 'text', visible: fields => fields.sourceType === 'volume' },
    { key: 'volume', control: 'text', visible: fields => fields.sourceType === 'volume' },
    { key: 'readOnly', control: 'switch' },
    ...diskLimitFields.map(key => ({ key, control: 'limit' as const }))
  ],
  interface: [
    { key: 'mac', control: 'text', identity: true, automatic: 'mac' },
    { key: 'sourceType', control: 'select', options: ['network', 'bridge'] },
    { key: 'network', control: 'text', visible: fields => fields.sourceType === 'network' },
    { key: 'bridge', control: 'text', visible: fields => fields.sourceType === 'bridge' },
    { key: 'model', control: 'select', options: ['virtio', 'e1000e', 'e1000', 'rtl8139'] }
  ],
  graphics: [
    { key: 'type', control: 'select', options: ['vnc', 'spice'] },
    { key: 'listen', control: 'select', options: ['address', 'socket', 'none'] },
    { key: 'address', control: 'text', visible: fields => fields.listen === 'address' },
    { key: 'port', control: 'number', automatic: 'port' }
  ]
}

/**
 * What an owner may change on a device. The orchestrator decides (`owner-hardware-policy.ts`); this only keeps the
 * form from offering what it refuses.
 */
const ownerFields: Record<FieldKind, readonly string[]> = { disk: ['bus'], interface: ['model'], graphics: ['type'] }

const isOptionName = (key: string): key is OptionName => (optionNames as readonly string[]).includes(key)

const asText = (value: FieldValue | undefined) => (value === null || value === undefined ? '' : String(value))

/** A limit as entered: MiB/s for bytes, a plain count for operations. */
const limitText = (key: DiskLimitField, value: FieldValue | undefined) => {
  if (typeof value !== 'number') return ''
  return isByteLimit(key) ? String(Number((value / bytesPerMebibyte).toFixed(2))) : String(value)
}

const limitValue = (key: DiskLimitField, text: string): FieldValue => {
  if (text.trim() === '') return null
  const entered = Number(text)
  if (!Number.isFinite(entered)) return Number.NaN
  return isByteLimit(key) ? Math.round(entered * bytesPerMebibyte) : entered
}

const LimitInput = ({
  limit,
  value,
  onChange,
  ...props
}: Omit<ComponentProps<typeof NumberInput>, 'value' | 'onChange'> & {
  limit: DiskLimitField
  value: FieldValue
  onChange: (value: FieldValue) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const [text, setText] = useTypedText(
    value,
    saved => limitText(limit, saved),
    typed => limitValue(limit, typed)
  )
  return (
    <NumberInput
      {...props}
      name={limit}
      min={0}
      step={isByteLimit(limit) ? 'any' : 1}
      unit={isByteLimit(limit) ? t('detail.unitMebibytes') : t('detail.unitOperations')}
      autoComplete='off'
      placeholder={t('detail.noLimit')}
      value={text}
      onChange={event => {
        setText(event.target.value)
        onChange(limitValue(limit, event.target.value))
      }}
    />
  )
}

/** The typed fields of one device: a control per field, with the refusals that name it. */
export const DeviceFieldsForm = ({
  hostId,
  supportedOptions,
  kind,
  fields,
  saved,
  added,
  disabled,
  errors,
  administers = false,
  onChange
}: {
  hostId?: string
  supportedOptions?: Record<string, string[]>
  kind: FieldKind
  fields: DeviceFields
  /** The saved fields of a saved device, to mark what changed. Absent for an added device. */
  saved?: DeviceFields
  added: boolean
  disabled: boolean
  /** Error codes by field name. */
  errors: Record<string, string[]>
  /** Offers every field. Others get only what an owner may change; the rest is read-only. */
  administers?: boolean
  onChange: (key: string, value: FieldValue) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const idBase = useId()
  const locale = useLocale()
  const sources = useDeviceSources(hostId, fields)
  const client = useQueryClient()
  const [manualBridge, setManualBridge] = useState(false)
  const [creating, setCreating] = useState(false)
  const [diskName, setDiskName] = useState('')
  const [size, setSize] = useState('20')
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState('')
  const failureText = useFailureText()
  const nameValid = diskVolumeNamePattern.test(diskName)
  const sizeGiB = Number(size)
  const sizeValid = Number.isInteger(sizeGiB) && sizeGiB >= 1 && sizeGiB <= diskVolumeMaxGiB
  const closeNewDisk = () => {
    setCreating(false)
    setFailure('')
  }
  const createDisk = async () => {
    if (!hostId || !sources.poolUuid || pending) return
    setPending(true)
    setFailure('')
    try {
      const result = await createDiskVolumeAction(hostId, sources.poolUuid, diskName, sizeGiB)
      if (!result.ok) {
        const error = new ActionResultError(result.error)
        // A translated reason stands alone. The general sentence for its code can contradict it: "refresh" does not free a name.
        const reason = result.error.messageKey ? failureText.describe(error).detail : undefined
        setFailure(reason ?? failureText.message(error))
        return
      }
      onChange('volume', diskName)
      onChange('format', diskName.toLowerCase().endsWith('.qcow2') ? 'qcow2' : 'raw')
      setCreating(false)
      await client.invalidateQueries({ queryKey: ['virtual-machines', 'device-volumes', hostId, sources.poolUuid] })
    } catch {
      setFailure(t('detail.createFailed'))
    } finally {
      setPending(false)
    }
  }
  const label = (key: string) => t(`fields.${kind}.${key}` as never)
  const optionLabel = (name: OptionName, value: string) => t(`options.${name}.${value}` as never)
  const errorText = (key: string) => {
    const codes = errors[key]
    return codes ? codes.map(code => t(`errors.${code}` as never)).join(' ') : undefined
  }

  const connectionKeys = ['sourceType', 'file', 'pool', 'volume', 'network', 'bridge', 'listen', 'address', 'port']
  const visible = specs[kind].filter(spec => spec.visible?.(fields) ?? true)
  const groups = [
    {
      title: t('detail.general'),
      description: undefined,
      fields: visible.filter(spec => !connectionKeys.includes(spec.key) && spec.control !== 'limit')
    },
    {
      title: kind === 'disk' ? t('detail.storageSource') : t('detail.connection'),
      description: administers ? undefined : t('detail.connectionReadOnly'),
      fields: visible.filter(spec => connectionKeys.includes(spec.key))
    },
    {
      title: t('detail.limits'),
      description: administers ? t('detail.limitsHint') : t('detail.limitsReadOnly'),
      fields: visible.filter(spec => spec.control === 'limit')
    }
  ].filter(group => group.fields.length > 0)
  return (
    <SettingsSections>
      {groups.map(group => (
        <SettingsSection
          key={group.title}
          title={group.title}
          description={group.description}
        >
          {group.fields.map(spec => {
            const value = fields[spec.key]
            const locked = spec.identity === true && !added
            const reserved = !administers && !ownerFields[kind].includes(spec.key)
            const modified = saved ? !Object.is(saved[spec.key], value) : undefined
            const common = {
              controlId: `${idBase}-${spec.key}`,
              label: label(spec.key),
              error: errorText(spec.key),
              modified
            }
            if (spec.control === 'limit' && isDiskLimitField(spec.key)) {
              const limit = spec.key
              return (
                <SettingsField
                  key={limit}
                  {...common}
                >
                  <LimitInput
                    limit={limit}
                    id={common.controlId}
                    aria-invalid={Boolean(common.error)}
                    disabled={disabled || pending || reserved}
                    value={value ?? null}
                    onChange={next => onChange(limit, next)}
                  />
                </SettingsField>
              )
            }
            if (spec.control === 'switch') {
              return (
                <SettingsField
                  key={spec.key}

                  {...common}
                >
                  <Switch
                    checked={value === true}
                    disabled={disabled || pending || reserved}
                    onCheckedChange={checked => onChange(spec.key, checked)}
                  />
                </SettingsField>
              )
            }
            if (spec.control === 'select' && isOptionName(spec.key)) {
              const name = spec.key
              const current = asText(value)
              // A value the editor can read but not set, such as a block device source, stays visible.
              const hostPath = kind === 'disk' && spec.key === 'bus' ? 'disk.target.bus' : kind + '.' + spec.key
              const hostValues = supportedOptions?.[hostPath]
              const allowed = (spec.options ?? []).filter(
                option => hostValues === undefined || hostValues.includes(option)
              )
              const options = current && !allowed.includes(current) ? [...allowed, current] : allowed
              const shortList = allowed.length >= 2 && allowed.length <= 4 && allowed.includes(current)
              if (shortList) {
                return (
                  <SettingsField
                    key={spec.key}
                    {...common}
                    contentClassName='shrink max-w-full'
                  >
                    <OptionSegments
                      label={common.label}
                      value={current}
                      options={allowed.map(option => ({ value: option, label: optionLabel(name, option) }))}
                      disabled={disabled || pending || reserved}
                      onChange={next => onChange(spec.key, next)}
                    />
                  </SettingsField>
                )
              }
              return (
                <SettingsField
                  key={spec.key}

                  {...common}
                >
                  <Select
                    value={current === '' ? undefined : current}
                    disabled={disabled || pending || reserved}
                    onValueChange={next => onChange(spec.key, next)}
                  >
                    <SelectTrigger
                      id={common.controlId}
                      aria-invalid={Boolean(common.error)}
                      className='w-44 max-w-full'
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {options.map(option => {
                        const settable = allowed.includes(option)
                        return (
                          <SelectItem
                            key={option}
                            value={option}
                            disabled={!settable}
                          >
                            {optionLabel(name, option)}
                          </SelectItem>
                        )
                      })}
                    </SelectContent>
                  </Select>
                </SettingsField>
              )
            }
            const suggestions = spec.key === 'bridge' ? (sources.bridges ?? []) : []
            if (
              (spec.key === 'pool' ||
                spec.key === 'volume' ||
                spec.key === 'network' ||
                (spec.key === 'bridge' &&
                  !manualBridge &&
                  (sources.bridges?.includes(asText(value)) || !value) &&
                  !!sources.bridges?.length)) &&
              hostId
            ) {
              const names =
                { pool: sources.pool, volume: sources.volume, network: sources.network, bridge: sources.bridges ?? [] }[
                  spec.key
                ] ?? []
              const current = asText(value)
              return (
                <SettingsField
                  key={spec.key}
                  {...common}
                  wide
                >
                  <Select
                    value={current || undefined}
                    disabled={disabled || pending || reserved || (spec.key === 'volume' && !sources.poolUuid)}
                    onValueChange={next => {
                      if (spec.key === 'bridge' && next === '__manual__') {
                        setManualBridge(true)
                        return
                      }
                      onChange(spec.key, next)
                      if (spec.key === 'pool') closeNewDisk()
                      const volume = sources.volumes.find(item => item.name === next)
                      if (spec.key === 'volume' && volume && (volume.format === 'qcow2' || volume.format === 'raw'))
                        onChange('format', volume.format)
                    }}
                  >
                    <SelectTrigger
                      id={common.controlId}
                      className='w-full'
                    >
                      <SelectValue
                        placeholder={
                          spec.key === 'network' || spec.key === 'bridge'
                            ? t('detail.selectNetwork')
                            : t('detail.selectStorage')
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {[...new Set([...names, ...(current ? [current] : [])])].map(option => (
                        <SelectItem
                          key={option}
                          value={option}
                          disabled={!names.includes(option)}
                        >
                          {option}
                        </SelectItem>
                      ))}
                      {spec.key === 'bridge' ? (
                        <SelectItem value='__manual__'>{t('detail.manualBridge')}</SelectItem>
                      ) : null}
                    </SelectContent>
                  </Select>
                </SettingsField>
              )
            }
            const listId = common.controlId + '-choices'
            let description: string | undefined
            if (locked) description = t('detail.identityLocked')
            if (spec.key === 'address') description = t('detail.addressDefault')
            let placeholder: string | undefined
            if (spec.automatic === 'mac' && !locked) placeholder = t('detail.macAuto')
            if (spec.automatic === 'port') placeholder = t('detail.portAuto')
            return (
              <SettingsField
                key={spec.key}

                {...common}
                description={description}
                wide={spec.key === 'file'}
                contentClassName={spec.key === 'file' ? undefined : 'w-full max-w-64 shrink'}
              >
                <Input
                  name={spec.key}
                  id={common.controlId}
                  aria-invalid={Boolean(common.error)}
                  list={suggestions.length ? listId : undefined}
                  autoComplete='off'
                  spellCheck={false}
                  disabled={disabled || locked || pending || reserved}
                  type={spec.control === 'number' ? 'number' : undefined}
                  inputMode={spec.control === 'number' ? 'numeric' : undefined}
                  placeholder={placeholder}
                  value={asText(value)}
                  onChange={event => {
                    const text = event.target.value
                    if (spec.control !== 'number') onChange(spec.key, spec.key === 'address' && !text ? null : text)
                    else onChange(spec.key, text.trim() === '' ? null : Number(text))
                  }}
                />
                {suggestions.length ? (
                  <datalist id={listId}>
                    {suggestions.map(name => (
                      <option
                        key={name}
                        value={name}
                      />
                    ))}
                  </datalist>
                ) : null}
              </SettingsField>
            )
          })}
          {kind === 'disk' && group.title === t('detail.storageSource') && fields.sourceType === 'file' && hostId ? (
            <SettingsItem
              title={t('detail.browseStorage')}
              description={t('detail.browseStorageHint')}
            >
              <Button
                variant='secondary'
                disabled={disabled || pending}
                onClick={() => onChange('sourceType', 'volume')}
              >
                {t('detail.selectStorage')}
              </Button>
            </SettingsItem>
          ) : null}
          {kind === 'disk' && group.title === t('detail.storageSource') && sources.matchedVolume ? (
            <>
              <SettingsItem title={t('detail.diskCapacity')}>
                {sources.matchedVolume.capacityBytes == null
                  ? '—'
                  : formatBytes(sources.matchedVolume.capacityBytes, { locale, precision: 'compact' })}
              </SettingsItem>
              <SettingsItem title={t('detail.diskAllocated')}>
                {sources.matchedVolume.allocationBytes == null
                  ? '—'
                  : formatBytes(sources.matchedVolume.allocationBytes, { locale, precision: 'compact' })}
              </SettingsItem>
            </>
          ) : null}
          {kind === 'disk' &&
          group.title === t('detail.storageSource') &&
          fields.sourceType === 'volume' &&
          fields.device !== 'cdrom' &&
          hostId &&
          sources.poolUuid ? (
            <SettingsField
              label={t('detail.newDisk')}
              description={t('detail.newDiskHint')}
              wide
            >
              {creating ? (
                <div className='grid w-full gap-3'>
                  <FormField
                    layout='vertical'
                    label={t('detail.diskName')}
                    error={
                      diskName && !nameValid
                        ? t('detail.diskNameInvalid', { max: String(diskVolumeBaseNameMaxLength) })
                        : undefined
                    }
                  >
                    <Input
                      placeholder={t('detail.diskNameExample')}
                      value={diskName}
                      disabled={pending}
                      onChange={event => {
                        setDiskName(event.target.value)
                        setFailure('')
                      }}
                    />
                  </FormField>
                  <FormField
                    layout='vertical'
                    label={t('detail.diskSize')}
                    error={sizeValid ? undefined : t('detail.diskSizeInvalid', { max: String(diskVolumeMaxGiB) })}
                  >
                    <NumberInput
                      unit='GiB'
                      min={1}
                      max={diskVolumeMaxGiB}
                      value={size}
                      disabled={pending}
                      onChange={event => {
                        setSize(event.target.value)
                        setFailure('')
                      }}
                    />
                  </FormField>
                  {failure ? (
                    <p
                      role='alert'
                      className='text-danger'
                    >
                      {failure}
                    </p>
                  ) : null}
                  <div className='flex gap-2'>
                    <Button
                      disabled={pending || disabled || !nameValid || !sizeValid}
                      onClick={() => void createDisk()}
                    >
                      {t('detail.createDisk')}
                    </Button>
                    <Button
                      disabled={pending}
                      variant='secondary'
                      onClick={closeNewDisk}
                    >
                      {t('detail.cancelCreate')}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  aria-label={t('detail.createDisk')}
                  disabled={disabled || pending}
                  variant='secondary'
                  onClick={() => setCreating(true)}
                >
                  {t('detail.createDisk')}
                </Button>
              )}
            </SettingsField>
          ) : null}
        </SettingsSection>
      ))}
    </SettingsSections>
  )
}

/** The refusal codes of one device by field name (`''` for the whole device), from the draft's or the server's keyed errors. */
export const deviceFieldErrors = (errors: Record<string, string[]>, deviceId: string) => {
  const prefix = definitionErrorKey(deviceId, '')
  const byField: Record<string, string[]> = {}
  for (const [key, codes] of Object.entries(errors)) {
    if (key.startsWith(prefix)) byField[key.slice(prefix.length)] = codes
  }
  return byField
}
