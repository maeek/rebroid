'use client'

import type { ReactNode } from 'react'
import { IconArrowDown, IconArrowUp } from '@tabler/icons-react'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NumberInput } from '@/components/ui/number-input'
import { NumberSliderField } from '@/components/ui/number-slider-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useTypedText } from '@/hooks/use-typed-text'
import { formatDisplayNumber } from '@/lib/format'
import {
  SettingsBlock,
  SettingsField,
  SettingsItem,
  SettingsSection,
  SettingsSections
} from '@/shared/ui/settings/settings-layout'
import { GuestEvents, MemoryTuning, ProcessorTuning } from '../tuning/tuning-sections'
import { CpuGrid } from './cpu-grid'
import { effectiveResources, resourceLimits, setResource, type Draft } from './definition-draft'
import { OptionSegments } from './option-segments'
import { deviceOptionLabel } from './xml-device-field-options'
import type { EditorDevice } from './hardware-rows'
import type { ResourceSection } from './insight-markers'
import type { TuningEditor } from '../tuning/use-tuning-draft'
import type { VirtualMachineDefinition, VirtualMachineHostResources } from '@/shared/contracts/virtual-machines'

type Tuning = Record<string, string>

/** libvirt counts memory in MiB; people set it in GiB, as when they create the machine. */
const mibPerGib = 1024
const gibText = (mib: number | null) => (Number.isFinite(mib) ? String(Number(mib) / mibPerGib) : '')
const mibOf = (gib: string) => (gib === '' ? NaN : Math.round(Number(gib) * mibPerGib))

/** The resources and tuning a draft gives the machine, and whether they are consistent. */
export const resourceState = (
  definition: VirtualMachineDefinition,
  draft: Draft,
  capacity: VirtualMachineHostResources | undefined,
  /** Whether the account may change the tuning the definition carries. */
  allowTuning: boolean
) => {
  const values = effectiveResources(definition.resources, draft)
  const memoryMax = Math.min(
    resourceLimits.memoryMiB.max,
    Math.max(
      definition.resources.memoryMiB ?? 16,
      capacity?.memory.totalKib ? Math.floor(capacity.memory.totalKib / 1024) : resourceLimits.memoryMiB.max
    )
  )
  const advanced = allowTuning && !!definition.tuning
  const settings: Tuning = { ...definition.tuning, ...draft.tuning }
  const memoryInvalid = !!draft.resources?.memoryMiB && Number(values.memoryMiB) > memoryMax
  const topologyChanged =
    !!draft.resources?.vcpus || 'threads' in (draft.tuning ?? {}) || 'sockets' in (draft.tuning ?? {})
  const topologyInvalid =
    advanced &&
    topologyChanged &&
    (!isCount(settings.sockets) ||
      !isCount(settings.threads) ||
      !Number.isInteger(Number(values.vcpus) / Number(settings.sockets) / Number(settings.threads)))
  return { values, memoryMax, advanced, settings, invalid: memoryInvalid || topologyInvalid }
}

/** The draft with one tuning value set, or dropped again when it matches the stored definition. */
/** A socket or thread count: a whole number of at least one. */
const isCount = (value: string | undefined) => /^[1-9]\d*$/.test(value ?? '')

const tuneDraft = (definition: VirtualMachineDefinition, draft: Draft, key: string, value: string): Draft => {
  const tuning = { ...draft.tuning, [key]: value }
  if (definition.tuning?.[key] === value) delete tuning[key]
  return { ...draft, tuning }
}

/** The devices a machine can boot from, in the stored boot order and then the rest. */
const bootEntries = (bootOrder: string | undefined, devices: readonly EditorDevice[]) => {
  const ids = (bootOrder ?? '').split(',').filter(Boolean)
  const candidates = devices.filter(
    device =>
      !device.removed &&
      (device.kind === 'disk' || device.kind === 'interface' || device.kind === 'hostdev' || ids.includes(device.id))
  )
  const order = ids.filter(id => candidates.some(device => device.id === id))
  const rest = candidates.filter(device => !order.includes(device.id))
  return {
    order,
    entries: [...order.map(id => candidates.find(device => device.id === id)!), ...rest]
  }
}

/** The order with one entry moved by `delta` places; unchanged when it cannot move. */
const moveInOrder = (order: readonly string[], id: string, delta: number) => {
  const ordered = [...order]
  const index = ordered.indexOf(id)
  const target = index + delta
  if (index < 0 || target < 0 || target >= ordered.length) return ordered
  ordered.splice(index, 1)
  ordered.splice(target, 0, id)
  return ordered
}

type PanelProps = {
  definition: VirtualMachineDefinition
  draft: Draft
  state: ReturnType<typeof resourceState>
  disabled: boolean
  capacity: VirtualMachineHostResources | undefined
  /** The CPU modes the host offers; absent while unknown. */
  cpuModes: string[] | undefined
  devices: readonly EditorDevice[]
  update: (change: (draft: Draft) => Draft) => void
  /** Pinning, scheduling, memory limits and guest events; null where the editor offers no tuning. */
  tuning: TuningEditor | null
}

type ChoiceKey = 'model' | 'boot'

const Choice = ({
  name,
  options,
  supported,
  value,
  disabled,
  onChange
}: {
  name: ChoiceKey
  options: string[]
  supported?: string[]
  value: string | undefined
  disabled: boolean
  onChange: (value: string) => void
}) => {
  const e = useTranslations('virtualMachines.machine.devices.editor')
  const available = supported ? options.filter(option => supported.includes(option)) : options
  const label = e(name === 'boot' ? 'bootOrder' : name)
  return (
    <SettingsItem
      title={label}
      description={name === 'model' ? e('modelHint') : undefined}
    >
      {available.length > 0 && available.includes(value ?? '') ? (
        <OptionSegments
          label={label}
          value={value ?? ''}
          options={available.map(option => ({ value: option, label: deviceOptionLabel(option) }))}
          disabled={disabled}
          onChange={onChange}
        />
      ) : (
        <Select
          disabled={disabled || (name === 'model' && value === 'custom')}
          value={value}
          onValueChange={onChange}
        >
          <SelectTrigger
            className='w-44'
            aria-label={label}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[...new Set([...available, value ?? 'default'])].map(option => (
              <SelectItem
                key={option}
                disabled={!available.includes(option)}
                value={option}
              >
                {deviceOptionLabel(option)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </SettingsItem>
  )
}

const Flag = ({
  name,
  on,
  off,
  settings,
  disabled,
  onChange
}: {
  name: 'pages' | 'menu'
  on: string
  off: string
  settings: Tuning
  disabled: boolean
  onChange: (value: string) => void
}) => {
  const e = useTranslations('virtualMachines.machine.devices.editor')
  return (
    <SettingsField
      label={e(name)}
      description={e(name === 'menu' ? 'menuHint' : 'pagesHint')}
    >
      <Switch
        disabled={disabled}
        checked={settings[name] === on}
        onCheckedChange={checked => onChange(checked ? on : off)}
      />
    </SettingsField>
  )
}

const TextSetting = ({
  name,
  settings,
  disabled,
  onChange
}: {
  name: 'cpuset' | 'shares'
  settings: Tuning
  disabled: boolean
  onChange: (value: string) => void
}) => {
  const e = useTranslations('virtualMachines.machine.devices.editor')
  return (
    <SettingsField
      label={e(name)}
      description={name === 'cpuset' ? e('affinity') : e('sharesHint')}
    >
      <Input
        className='w-36'
        disabled={disabled}
        placeholder={name === 'cpuset' ? '0-3,6' : '1024'}
        value={settings[name] ?? ''}
        onChange={event => onChange(event.target.value)}
      />
    </SettingsField>
  )
}

/** A topology count, typed as a whole number. */
const CountSetting = ({
  name,
  settings,
  disabled,
  onChange
}: {
  name: 'sockets' | 'threads'
  settings: Tuning
  disabled: boolean
  onChange: (value: string) => void
}) => {
  const e = useTranslations('virtualMachines.machine.devices.editor')
  return (
    <SettingsField label={e(name)}>
      <NumberInput
        min={1}
        step={1}
        disabled={disabled}
        value={settings[name] ?? ''}
        aria-invalid={!isCount(settings[name]) || undefined}
        onChange={event => onChange(event.target.value)}
      />
    </SettingsField>
  )
}

const ProcessorPanel = ({ definition, state, disabled, capacity, cpuModes, update, tuning }: PanelProps) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const e = useTranslations('virtualMachines.machine.devices.editor')
  const { values, settings } = state
  const { advanced } = state
  const tune = (key: string) => (value: string) => update(draft => tuneDraft(definition, draft, key, value))
  const setVcpus = (value: number) => update(draft => setResource(draft, definition.resources, 'vcpus', value))
  return (
    <SettingsSections>
      <SettingsSection title={e('allocation')}>
        <SettingsBlock>
          <CpuGrid
            title={e('grid')}
            hint={e('gridHint')}
            label={t('resources.vcpus')}
            value={values.vcpus}
            capacity={capacity?.cpuCount}
            disabled={disabled}
            onChange={setVcpus}
          />
        </SettingsBlock>
        <SettingsField
          label={t('resources.vcpus')}
          description={t('resources.vcpusHint')}
        >
          <NumberInput
            disabled={disabled}
            {...resourceLimits.vcpus}
            value={Number.isNaN(values.vcpus) ? '' : (values.vcpus ?? '')}
            onChange={event => setVcpus(event.target.valueAsNumber)}
          />
        </SettingsField>
        {advanced ? (
          <Choice
            name='model'
            options={['host-model', 'host-passthrough']}
            supported={cpuModes}
            value={settings.model}
            disabled={disabled}
            onChange={tune('model')}
          />
        ) : null}
      </SettingsSection>
      {advanced ? (
        <>
          <SettingsSection
            title={e('topology')}
            description={e('topologyHint')}
          >
            <CountSetting
              name='sockets'
              settings={settings}
              disabled={disabled}
              onChange={tune('sockets')}
            />
            <CountSetting
              name='threads'
              settings={settings}
              disabled={disabled}
              onChange={tune('threads')}
            />
          </SettingsSection>
          {/* Pinning and weight below replace the plain fields while tuning can be read. */}
          {tuning && !tuning.query.isError ? null : (
            <SettingsSection title={e('advanced')}>
              <TextSetting
                name='cpuset'
                settings={settings}
                disabled={disabled}
                onChange={tune('cpuset')}
              />
              <TextSetting
                name='shares'
                settings={settings}
                disabled={disabled}
                onChange={tune('shares')}
              />
            </SettingsSection>
          )}
        </>
      ) : null}
      {tuning ? (
        <ProcessorTuning
          editor={tuning}
          disabled={disabled}
        />
      ) : null}
    </SettingsSections>
  )
}

const MemoryPanel = ({ definition, state, disabled, update, tuning }: PanelProps) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const e = useTranslations('virtualMachines.machine.devices.editor')
  const locale = useLocale()
  const { values, memoryMax, settings } = state
  const [memory, setMemory] = useTypedText(values.memoryMiB, gibText, mibOf)
  return (
    <SettingsSections>
      <SettingsSection title={e('allocation')}>
        <SettingsField
          label={t('resources.memoryMiB')}
          description={e('memoryRange', { max: formatDisplayNumber(memoryMax / mibPerGib, locale) })}
          wide
        >
          <NumberSliderField
            rangeLabel={t('resources.memoryMiB')}
            value={memory}
            onValueChange={value => {
              setMemory(value)
              update(draft => setResource(draft, definition.resources, 'memoryMiB', mibOf(value)))
            }}
            min={resourceLimits.memoryMiB.min / mibPerGib}
            rangeMin={0.5}
            step={0.5}
            max={memoryMax / mibPerGib}
            inputSuffix='GiB'
            suffix=' GiB'
            allowEmpty
            disabled={disabled}
          />
        </SettingsField>
      </SettingsSection>
      {state.advanced ? (
        <SettingsSection title={e('memory')}>
          <Flag
            name='pages'
            on='huge'
            off='standard'
            settings={settings}
            disabled={disabled}
            onChange={value => update(draft => tuneDraft(definition, draft, 'pages', value))}
          />
        </SettingsSection>
      ) : null}
      {tuning ? (
        <MemoryTuning
          editor={tuning}
          disabled={disabled}
        />
      ) : null}
    </SettingsSections>
  )
}

const BootPanel = ({ definition, state, disabled, devices, update, tuning }: PanelProps) => {
  const e = useTranslations('virtualMachines.machine.devices.editor')
  const { settings } = state
  const tune = (key: string) => (value: string) => update(draft => tuneDraft(definition, draft, key, value))
  const { order, entries } = bootEntries(settings.bootOrder, devices)
  const setOrder = (next: readonly string[]) => tune('bootOrder')(next.join(','))
  return (
    <SettingsSections>
      <SettingsSection title={e('startup')}>
        {settings.bootOrder !== undefined ? (
          <SettingsBlock className='grid gap-3'>
            <div className='grid gap-1'>
              <h3 className='text-sm font-medium'>{e('bootOrder')}</h3>
              <p className='text-xs text-foreground-muted'>{e('bootOrderHint')}</p>
            </div>
            <ol className='grid gap-2'>
              {entries.map(device => {
                const index = order.indexOf(device.id)
                const position = index >= 0 ? index + 1 : null
                return (
                  <li
                    key={device.id}
                    className='flex items-center gap-3 rounded-control bg-surface-band px-3 py-2'
                  >
                    <Switch
                      aria-label={device.row.name}
                      checked={index >= 0}
                      disabled={disabled || (index >= 0 && order.length === 1)}
                      onCheckedChange={checked =>
                        setOrder(checked ? [...order, device.id] : order.filter(id => id !== device.id))
                      }
                    />
                    <span
                      aria-hidden
                      className='w-4 text-end text-xs tabular-nums text-foreground-muted'
                    >
                      {position}
                    </span>
                    <span className='min-w-0 flex-1 truncate text-sm'>
                      {device.row.name}
                      {device.row.detail ? (
                        <span className='ms-2 text-xs text-foreground-muted'>{device.row.detail}</span>
                      ) : null}
                    </span>
                    <Button
                      size='sm'
                      variant='ghost'
                      aria-label={e('moveUp')}
                      disabled={disabled || index <= 0}
                      onClick={() => setOrder(moveInOrder(order, device.id, -1))}
                    >
                      <IconArrowUp className='size-4' />
                    </Button>
                    <Button
                      size='sm'
                      variant='ghost'
                      aria-label={e('moveDown')}
                      disabled={disabled || index < 0 || index >= order.length - 1}
                      onClick={() => setOrder(moveInOrder(order, device.id, 1))}
                    >
                      <IconArrowDown className='size-4' />
                    </Button>
                  </li>
                )
              })}
            </ol>
          </SettingsBlock>
        ) : null}
        {settings.bootOrder === undefined && settings.boot === 'per-device' ? (
          <SettingsItem
            title={e('bootOrder')}
            description={e('manual')}
          />
        ) : null}
        {settings.bootOrder === undefined && settings.boot !== 'per-device' ? (
          <Choice
            name='boot'
            options={['hd', 'cdrom', 'network', 'fd']}
            value={settings.boot}
            disabled={disabled}
            onChange={tune('boot')}
          />
        ) : null}
        <Flag
          name='menu'
          on='yes'
          off='no'
          settings={settings}
          disabled={disabled}
          onChange={tune('menu')}
        />
      </SettingsSection>
      {tuning ? (
        <GuestEvents
          editor={tuning}
          disabled={disabled}
        />
      ) : null}
    </SettingsSections>
  )
}

const panels: Record<ResourceSection, (props: PanelProps) => ReactNode> = {
  cpu: ProcessorPanel,
  ram: MemoryPanel,
  boot: BootPanel
}

/** The editor's panel for the machine's processor, memory or boot settings. */
export const ResourcePanel = ({ section, ...props }: PanelProps & { section: ResourceSection }) => {
  const Panel = panels[section]
  return <Panel {...props} />
}
