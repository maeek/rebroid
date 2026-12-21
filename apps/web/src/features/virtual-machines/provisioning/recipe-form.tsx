'use client'

import { useState, type ReactNode } from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { useLocale, useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { NumberSliderField } from '@/components/ui/number-slider-field'
import { Section } from '@/components/ui/section'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { controlHoverClassName, controlSurfaceClassName, focusRingClassName } from '@/components/ui/surface'
import { Switch } from '@/components/ui/switch'
import { formatBytes } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import {
  diskImages,
  installImages,
  sizesFor,
  volumeKey,
  withPreset,
  type DiskSource,
  type DraftProblem,
  type MachineSize,
  type RecipeDraft
} from './recipe-draft'
import type {
  VirtualMachineCreationOptions,
  VirtualMachineOsPreset,
  VirtualMachineRecipe
} from '@/shared/contracts/virtual-machines'

const mib = 1024 ** 2

/** Every section lays its fields on the same two columns, so controls line up from one section to the next. */
export const formGridClassName = 'grid items-start gap-x-6 gap-y-5 md:grid-cols-2'
const gib = 1024 ** 3

/**
 * A number with a slider between its limits, for sizes. Typing keeps what was typed until it is a number; the
 * slider and the typed value stay in step.
 */
const SizeField = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onValueChange
}: {
  label: string
  value: number
  min: number
  max: number | null
  step?: number
  unit: string
  onValueChange: (value: number) => void
}) => {
  const [text, setText] = useState(String(value))
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    setText(String(value))
  }
  return (
    <NumberSliderField
      layout='side-by-side'
      rangeLabel={label}
      value={text}
      min={min}
      max={max !== null && max >= min ? max : null}
      step={step}
      inputSuffix={unit}
      suffix={` ${unit}`}
      onValueChange={next => {
        setText(next)
        const number = Number(next)
        if (next.trim() === '' || !Number.isFinite(number)) return
        const rounded = Math.round(number / step) * step
        setShown(rounded)
        onValueChange(rounded)
      }}
    />
  )
}

/** The whole gigabytes a pool still has room for, or null when the pool is unknown. */
const poolRoomGib = (options: VirtualMachineCreationOptions, poolUuid: string) => {
  const pool = options.pools.find(candidate => candidate.uuid === poolUuid)
  return pool ? Math.floor(pool.availableBytes / gib) : null
}

const minimumDiskGib = (options: VirtualMachineCreationOptions, draft: RecipeDraft) =>
  options.presets.find(preset => preset.id === draft.osPreset)?.minimum.diskGib ?? 1

export const useMemoryText = () => {
  const locale = useLocale()
  return (memoryMib: number) => formatBytes(memoryMib * mib, { precision: 'compact', locale })
}

/** A grid of large choices, each a radio: systems and sizes. Every tile has the same height and one line per text. */
const ChoiceTiles = <Value extends string>({
  label,
  value,
  onValueChange,
  options,
  className
}: {
  label: string
  value: Value
  onValueChange: (value: Value) => void
  options: readonly {
    value: Value
    title: string
    detail?: ReactNode
    badge?: ReactNode
    leading?: ReactNode
    disabled?: boolean
  }[]
  className?: string
}) => (
  <RadioGroup
    aria-label={label}
    value={value}
    onValueChange={(next: Value) => onValueChange(next)}
    className={cn('grid gap-2.5', className)}
  >
    {options.map(option => (
      <Radio.Root
        key={option.value}
        value={option.value}
        disabled={option.disabled}
        className={cn(
          controlSurfaceClassName,
          controlHoverClassName,
          focusRingClassName,
          '@container/tile flex h-16 min-w-0 cursor-pointer items-center gap-3 rounded-control px-3.5 text-start motion-safe:transition-[background-color,border-color,box-shadow]',
          'data-[checked]:border-primary/70 data-[checked]:bg-primary/10 data-[checked]:inset-ring data-[checked]:inset-ring-primary/35',
          'data-[disabled]:pointer-events-none data-[disabled]:opacity-50'
        )}
      >
        {option.leading}
        <span className='grid min-w-0 flex-1 gap-0.5'>
          <span className='flex min-w-0 items-center gap-2'>
            <span
              className='truncate text-sm font-medium'
              title={option.title}
            >
              {option.title}
            </span>
            {option.badge}
          </span>
          {option.detail ? <span className='truncate text-xs text-foreground-muted'>{option.detail}</span> : null}
        </span>
      </Radio.Root>
    ))}
  </RadioGroup>
)

const familyOrder = ['linux', 'windows', 'bsd', 'other'] as const

const SystemPicker = ({
  presets,
  draft,
  onChange
}: {
  presets: readonly VirtualMachineOsPreset[]
  draft: RecipeDraft
  onChange: (draft: RecipeDraft) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning')
  return (
    <ChoiceTiles
      label={t('system.title')}
      value={draft.osPreset}
      onValueChange={id => {
        const preset = presets.find(item => item.id === id)
        if (preset) onChange(withPreset(draft, preset))
      }}
      className='grid-cols-[repeat(auto-fill,minmax(min(100%,14.5rem),1fr))]'
      options={familyOrder.flatMap(family =>
        presets
          .filter(preset => preset.family === family)
          .map(preset => ({
            value: preset.id,
            title: t(`presets.${preset.id}`),
            detail: t(`system.families.${preset.family}`),
            leading: <MachineIconTile icon={preset.icon} />
          }))
      )}
    />
  )
}

const SizePicker = ({
  preset,
  draft,
  options,
  problem,
  onChange
}: {
  preset: VirtualMachineOsPreset
  draft: RecipeDraft
  options: VirtualMachineCreationOptions
  problem?: ReactNode
  onChange: (draft: RecipeDraft) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning.size')
  const memoryText = useMemoryText()
  const sizes = sizesFor(preset)
  const maxVcpus = options.capabilities.maxVcpus ?? options.capabilities.cpuCount
  const fits = (size: { vcpus: number; memoryMib: number }) =>
    size.vcpus <= maxVcpus && size.memoryMib <= options.capabilities.memoryMib
  return (
    <div className='grid gap-5'>
      <ChoiceTiles<MachineSize>
        label={t('title')}
        value={draft.size}
        onValueChange={size => {
          if (size === 'custom') onChange({ ...draft, size })
          else onChange({ ...draft, size, ...sizes[size] })
        }}
        className='grid-cols-2 lg:grid-cols-4'
        options={[
          ...(['small', 'medium', 'large'] as const).map(size => ({
            value: size,
            title: t(size),
            badge:
              size === 'medium' ? (
                <span className='hidden shrink-0 rounded-full bg-primary/12 px-2 py-0.5 text-[0.6875rem] leading-4 font-medium text-primary @min-[11.5rem]/tile:inline-block'>
                  {t('recommended')}
                </span>
              ) : null,
            detail: t('spec', { vcpus: sizes[size].vcpus, memory: memoryText(sizes[size].memoryMib) }),
            disabled: !fits(sizes[size])
          })),
          {
            value: 'custom' as const,
            title: t('custom'),
            detail:
              draft.size === 'custom'
                ? t('spec', { vcpus: draft.vcpus, memory: memoryText(draft.memoryMib) })
                : t('customDetail')
          }
        ]}
      />
      {draft.size === 'custom' ? (
        <div className={formGridClassName}>
          <FormField
            layout='vertical'
            label={t('vcpus')}
            description={t('vcpusDescription', { count: options.capabilities.cpuCount })}
          >
            <SizeField
              label={t('vcpus')}
              unit='vCPU'
              min={1}
              max={Math.min(maxVcpus, options.capabilities.cpuCount)}
              value={draft.vcpus}
              onValueChange={vcpus => onChange({ ...draft, vcpus })}
            />
          </FormField>
          <FormField
            layout='vertical'
            label={t('memory')}
            description={t('memoryDescription', { memory: memoryText(options.capabilities.memoryMib) })}
          >
            <SizeField
              label={t('memory')}
              unit={t('unitGb')}
              min={0.5}
              step={0.5}
              max={Math.floor(options.capabilities.memoryMib / 512) / 2}
              value={draft.memoryMib / 1024}
              onValueChange={memoryGib => onChange({ ...draft, memoryMib: Math.round(memoryGib * 1024) })}
            />
          </FormField>
        </div>
      ) : null}
      {problem ? <p className='text-sm text-danger'>{problem}</p> : null}
    </div>
  )
}

const VolumeSelect = ({
  label,
  placeholder,
  value,
  volumes,
  options,
  onValueChange,
  allowNone
}: {
  label: string
  placeholder: string
  value: string | null
  volumes: VirtualMachineCreationOptions['volumes']
  options: VirtualMachineCreationOptions
  onValueChange: (value: string | null) => void
  allowNone?: string
}) => {
  const locale = useLocale()
  const poolName = (uuid: string) => options.pools.find(pool => pool.uuid === uuid)?.name ?? uuid
  const none = '__none__'
  return (
    <Select
      value={value ?? (allowNone ? none : '')}
      onValueChange={next => onValueChange(next === none || next === '' ? null : String(next))}
    >
      <SelectTrigger
        aria-label={label}
        className='w-full'
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allowNone ? <SelectItem value={none}>{allowNone}</SelectItem> : null}
        {volumes.map(volume => (
          <SelectItem
            key={volumeKey(volume.poolUuid, volume.name)}
            value={volumeKey(volume.poolUuid, volume.name)}
          >
            <span className='truncate'>{volume.name}</span>
            <span className='ms-2 text-xs text-foreground-muted'>
              {poolName(volume.poolUuid)}
              {volume.capacityBytes ? ` · ${formatBytes(volume.capacityBytes, { precision: 'compact', locale })}` : ''}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

const PoolSelect = ({
  value,
  options,
  onValueChange
}: {
  value: string
  options: VirtualMachineCreationOptions
  onValueChange: (value: string) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning.disk')
  const locale = useLocale()
  return (
    <Select
      value={value}
      onValueChange={next => onValueChange(String(next))}
    >
      <SelectTrigger
        aria-label={t('pool')}
        className='w-full'
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.pools.map(pool => (
          <SelectItem
            key={pool.uuid}
            value={pool.uuid}
          >
            {t('poolSpace', {
              name: pool.name,
              free: formatBytes(pool.availableBytes, { precision: 'compact', locale })
            })}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

const ToggleRow = ({
  label,
  description,
  checked,
  disabled,
  onCheckedChange
}: {
  label: string
  description?: string
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
}) => (
  <label className='flex min-w-0 items-start justify-between gap-4 py-1'>
    <span className='grid min-w-0 gap-0.5'>
      <span className='text-sm font-medium'>{label}</span>
      {description ? <span className='text-xs text-foreground-muted'>{description}</span> : null}
    </span>
    <Switch
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
    />
  </label>
)

const DiskChooser = ({
  draft,
  options,
  forTemplate,
  problem,
  onChange
}: {
  draft: RecipeDraft
  options: VirtualMachineCreationOptions
  forTemplate: boolean
  problem?: ReactNode
  onChange: (draft: RecipeDraft) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning.disk')
  const { disk } = draft
  const setDisk = (next: Partial<RecipeDraft['disk']>) => onChange({ ...draft, disk: { ...disk, ...next } })
  const images = diskImages(options.volumes)
  const sources: DiskSource[] = forTemplate ? ['new', 'clone', 'none'] : ['new', 'clone', 'existing', 'none']
  return (
    <div className='grid gap-5'>
      <SegmentedControl<DiskSource>
        aria-label={t('title')}
        className='justify-self-start'
        value={disk.source}
        onValueChange={source => setDisk({ source, volume: source === disk.source ? disk.volume : null })}
        options={sources.map(source => ({ value: source, label: t(`source.${source}`) }))}
      />
      {disk.source === 'new' ? (
        <div className={formGridClassName}>
          <FormField
            layout='vertical'
            label={t('pool')}
          >
            <PoolSelect
              value={disk.poolUuid}
              options={options}
              onValueChange={poolUuid => setDisk({ poolUuid })}
            />
          </FormField>
          <FormField
            layout='vertical'
            label={t('size')}
          >
            <SizeField
              label={t('size')}
              unit='GB'
              min={minimumDiskGib(options, draft)}
              max={poolRoomGib(options, disk.poolUuid)}
              value={disk.sizeGib}
              onValueChange={sizeGib => setDisk({ sizeGib })}
            />
          </FormField>
        </div>
      ) : null}
      {disk.source === 'existing' ? (
        <div className={formGridClassName}>
          <FormField
            layout='vertical'
            label={t('volume')}
            description={images.length === 0 ? t('imagesEmpty') : undefined}
          >
            <VolumeSelect
              label={t('volume')}
              placeholder={t('imagePlaceholder')}
              value={disk.volume}
              volumes={images}
              options={options}
              onValueChange={volume => setDisk({ volume })}
            />
          </FormField>
        </div>
      ) : null}
      {disk.source === 'clone' ? (
        <>
          <div className={formGridClassName}>
            <FormField
              layout='vertical'
              label={t('image')}
              description={images.length === 0 ? t('imagesEmpty') : undefined}
            >
              <VolumeSelect
                label={t('image')}
                placeholder={t('imagePlaceholder')}
                value={disk.volume}
                volumes={images}
                options={options}
                onValueChange={volume => setDisk({ volume })}
              />
            </FormField>
            {disk.mode === 'copy' ? (
              <FormField
                layout='vertical'
                label={t('pool')}
              >
                <PoolSelect
                  value={disk.poolUuid}
                  options={options}
                  onValueChange={poolUuid => setDisk({ poolUuid })}
                />
              </FormField>
            ) : null}
          </div>
          <ChoiceTiles<'copy' | 'linked'>
            label={t('title')}
            value={disk.mode}
            onValueChange={mode => setDisk({ mode })}
            className='md:grid-cols-2'
            options={(['linked', 'copy'] as const).map(mode => ({
              value: mode,
              title: t(`mode.${mode}`),
              detail: t(`mode.${mode}Description`)
            }))}
          />
          <div className={formGridClassName}>
            <ToggleRow
              label={t('grow')}
              description={disk.grow ? undefined : t('growDescription')}
              checked={disk.grow}
              onCheckedChange={grow => setDisk({ grow })}
            />
            {disk.grow ? (
              <SizeField
                label={t('grow')}
                unit='GB'
                min={minimumDiskGib(options, draft)}
                max={poolRoomGib(options, disk.mode === 'copy' ? disk.poolUuid : (disk.volume?.split('/')[0] ?? ''))}
                value={disk.sizeGib}
                onValueChange={sizeGib => setDisk({ sizeGib })}
              />
            ) : null}
          </div>
        </>
      ) : null}
      {disk.source === 'none' ? <p className='text-sm text-foreground-muted'>{t('none')}</p> : null}
      {problem ? <p className='text-sm text-danger'>{problem}</p> : null}
    </div>
  )
}

const NetworkSelect = ({
  draft,
  options,
  onChange
}: {
  draft: RecipeDraft
  options: VirtualMachineCreationOptions
  onChange: (draft: RecipeDraft) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning.network')
  const none = '__none__'
  const bridge = draft.network?.startsWith('bridge:') ? draft.network.slice('bridge:'.length) : null
  return (
    <div className={formGridClassName}>
      <FormField
        layout='vertical'
        label={t('label')}
      >
        <Select
          value={bridge !== null ? 'bridge' : (draft.network ?? none)}
          onValueChange={next => {
            const value = String(next)
            if (value === none) onChange({ ...draft, network: null })
            else if (value === 'bridge') onChange({ ...draft, network: 'bridge:br0' })
            else onChange({ ...draft, network: value })
          }}
        >
          <SelectTrigger className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.networks.map(network => (
              <SelectItem
                key={network.uuid}
                value={`network:${network.name}`}
              >
                {network.state === 'active'
                  ? t('network', { name: network.name })
                  : t('inactive', { name: network.name })}
              </SelectItem>
            ))}
            <SelectItem value='bridge'>{t('bridge')}</SelectItem>
            <SelectItem value={none}>{t('none')}</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
      {bridge !== null ? (
        <FormField
          layout='vertical'
          label={t('bridgeName')}
        >
          <Input
            value={bridge}
            maxLength={64}
            onChange={event => onChange({ ...draft, network: `bridge:${event.target.value.trim()}` })}
          />
        </FormField>
      ) : null}
    </div>
  )
}

const AdvancedSettings = ({
  draft,
  options,
  onChange
}: {
  draft: RecipeDraft
  options: VirtualMachineCreationOptions
  onChange: (draft: RecipeDraft) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning.advanced')
  const { capabilities } = options
  const set = <Key extends keyof RecipeDraft>(key: Key, value: RecipeDraft[Key]) => onChange({ ...draft, [key]: value })
  const firmwares: VirtualMachineRecipe['firmware'][] = ['bios', 'uefi', 'uefi-secure']
  const nicModels: VirtualMachineRecipe['nicModel'][] = ['virtio', 'e1000e', 'rtl8139']
  const busLabels: Record<VirtualMachineRecipe['diskBus'], string> = { virtio: 'VirtIO', sata: 'SATA', scsi: 'SCSI' }
  const nicLabels: Record<VirtualMachineRecipe['nicModel'], string> = {
    virtio: 'VirtIO',
    e1000e: 'Intel e1000e',
    rtl8139: 'Realtek 8139'
  }
  const videoLabels: Record<VirtualMachineRecipe['video'], string> = {
    virtio: 'VirtIO',
    qxl: 'QXL',
    vga: 'VGA',
    bochs: 'Bochs'
  }
  return (
    <div className='grid gap-5'>
      <div className={formGridClassName}>
        <FormField
          layout='vertical'
          label={t('firmware')}
        >
          <SegmentedControl
            aria-label={t('firmware')}
            value={draft.firmware}
            onValueChange={firmware => set('firmware', firmware)}
            options={firmwares.map(firmware => ({
              value: firmware,
              label: t(`firmwareOptions.${firmware}`),
              disabled:
                (firmware === 'uefi' && !capabilities.firmware.uefi) ||
                (firmware === 'uefi-secure' && !capabilities.firmware.secureBoot)
            }))}
          />
        </FormField>
        <FormField
          layout='vertical'
          label={t('cpuMode')}
        >
          <SegmentedControl
            aria-label={t('cpuMode')}
            value={draft.cpuMode}
            onValueChange={cpuMode => set('cpuMode', cpuMode)}
            options={capabilities.cpuModes.map(mode => ({ value: mode, label: t(`cpuModes.${mode}`) }))}
          />
        </FormField>
        <FormField
          layout='vertical'
          label={t('diskBus')}
        >
          <SegmentedControl
            aria-label={t('diskBus')}
            value={draft.diskBus}
            onValueChange={diskBus => set('diskBus', diskBus)}
            options={capabilities.diskBuses.map(bus => ({ value: bus, label: busLabels[bus] }))}
          />
        </FormField>
        <FormField
          layout='vertical'
          label={t('nicModel')}
        >
          <SegmentedControl
            aria-label={t('nicModel')}
            value={draft.nicModel}
            onValueChange={nicModel => set('nicModel', nicModel)}
            options={nicModels.map(model => ({ value: model, label: nicLabels[model] }))}
          />
        </FormField>
        <FormField
          layout='vertical'
          label={t('video')}
        >
          <SegmentedControl
            aria-label={t('video')}
            value={draft.video}
            onValueChange={video => set('video', video)}
            options={capabilities.videoModels.map(model => ({ value: model, label: videoLabels[model] }))}
          />
        </FormField>
        <FormField
          layout='vertical'
          label={t('clock')}
        >
          <SegmentedControl
            aria-label={t('clock')}
            value={draft.clock}
            onValueChange={clock => set('clock', clock)}
            options={(['utc', 'localtime'] as const).map(clock => ({ value: clock, label: t(`clocks.${clock}`) }))}
          />
        </FormField>
      </div>
      <div className='grid gap-x-6 gap-y-2 md:grid-cols-2'>
        <ToggleRow
          label={t('tpm')}
          description={t('tpmDescription')}
          checked={draft.tpm}
          disabled={!capabilities.tpm}
          onCheckedChange={tpm => set('tpm', tpm)}
        />
        <ToggleRow
          label={t('hyperv')}
          description={t('hypervDescription')}
          checked={draft.hyperv}
          onCheckedChange={hyperv => set('hyperv', hyperv)}
        />
        <ToggleRow
          label={t('guestAgent')}
          description={t('guestAgentDescription')}
          checked={draft.guestAgent}
          onCheckedChange={guestAgent => set('guestAgent', guestAgent)}
        />
        <ToggleRow
          label={t('sound')}
          checked={draft.sound}
          disabled={!capabilities.sound}
          onCheckedChange={sound => set('sound', sound)}
        />
        <ToggleRow
          label={t('autostart')}
          checked={draft.autostart}
          onCheckedChange={autostart => set('autostart', autostart)}
        />
      </div>
    </div>
  )
}

/**
 * The hardware of a new machine or template: system, size, disk, installation image and network in plain terms, and
 * every libvirt detail under Advanced, closed until asked for.
 */
export const RecipeForm = ({
  draft,
  options,
  forTemplate = false,
  problems,
  leading,
  onChange
}: {
  draft: RecipeDraft
  options: VirtualMachineCreationOptions
  forTemplate?: boolean
  problems: Partial<Record<'disk' | 'hardware', DraftProblem>>
  /** Sections that come before the system, such as the name. */
  leading?: ReactNode
  onChange: (draft: RecipeDraft) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning')
  const memoryText = useMemoryText()
  const preset = options.presets.find(item => item.id === draft.osPreset) ?? options.presets[0]
  const maxVcpus = options.capabilities.maxVcpus ?? options.capabilities.cpuCount
  const problemText = (problem: DraftProblem | undefined) => {
    if (!problem) return undefined
    if (problem === 'memoryTooLow')
      return t('problems.memoryTooLow', {
        system: t(`presets.${preset.id}`),
        memory: memoryText(preset.minimum.memoryMib)
      })
    if (problem === 'tooManyCpus') return t('problems.tooManyCpus', { count: String(maxVcpus) })
    if (problem === 'tooMuchMemory')
      return t('problems.tooMuchMemory', { memory: memoryText(options.capabilities.memoryMib) })
    return t(`problems.${problem}`)
  }
  const images = installImages(options.volumes)
  return (
    <div className='grid min-w-0 gap-5'>
      {leading}
      <Section
        surface='panel'
        title={t('system.title')}
        description={t('system.description')}
      >
        <SystemPicker
          presets={options.presets}
          draft={draft}
          onChange={onChange}
        />
      </Section>
      <Section
        surface='panel'
        title={t('size.title')}
        description={t('size.description')}
      >
        <SizePicker
          preset={preset}
          draft={draft}
          options={options}
          problem={problemText(problems.hardware)}
          onChange={onChange}
        />
      </Section>
      <Section
        surface='panel'
        title={t('disk.title')}
        description={t('disk.description')}
      >
        <DiskChooser
          draft={draft}
          options={options}
          forTemplate={forTemplate}
          problem={problemText(problems.disk)}
          onChange={onChange}
        />
      </Section>
      <Section
        surface='panel'
        title={t('install.title')}
        description={t('install.description')}
      >
        <div className={formGridClassName}>
          <FormField
            layout='vertical'
            label={t('install.label')}
            description={images.length === 0 ? t('install.empty') : undefined}
          >
            <VolumeSelect
              label={t('install.label')}
              placeholder={t('install.none')}
              value={draft.cdrom}
              volumes={images}
              options={options}
              allowNone={t('install.none')}
              onValueChange={cdrom => onChange({ ...draft, cdrom })}
            />
          </FormField>
        </div>
      </Section>
      <Section
        surface='panel'
        title={t('network.title')}
      >
        <NetworkSelect
          draft={draft}
          options={options}
          onChange={onChange}
        />
      </Section>
      <Section
        surface='panel'
        title={t('advanced.title')}
        description={t('advanced.description')}
        collapsible
      >
        <AdvancedSettings
          draft={draft}
          options={options}
          onChange={onChange}
        />
      </Section>
    </div>
  )
}
