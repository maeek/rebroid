'use client'

import { useState, type ReactNode } from 'react'
import { IconAdjustmentsHorizontal, IconCopy, IconLink, IconStack, IconStack2, IconStack3 } from '@tabler/icons-react'
import { useLocale, useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { DiffuseTransition } from '@/components/ui/diffuse-transition'
import { FormField } from '@/components/ui/form-field'
import { NumberSliderField } from '@/components/ui/number-slider-field'
import { Section } from '@/components/ui/section'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { formatMemorySize } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { formGridClassName } from './form-grid'
import { NewPoolShortcut, UploadImageShortcut } from './form-shortcuts'
import { NetworkPicker } from './network-picker'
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
const gib = 1024 ** 3

const systemGridClassName = 'grid-cols-[repeat(auto-fill,minmax(min(100%,14.5rem),1fr))]'
const sizeGridClassName = 'grid-cols-2 @min-[44rem]/sizes:grid-cols-4'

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
  const [shown, setShown] = useState<number | null>(value)
  if (value !== shown) {
    setShown(value)
    setText(String(value))
  }
  return (
    // An emptied or rounded number shows what the form keeps again once the field is left.
    <div onBlur={() => setShown(null)}>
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
    </div>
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
  return (memoryMib: number) => formatMemorySize(memoryMib * mib, locale)
}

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
      className={systemGridClassName}
      options={familyOrder.flatMap(family =>
        presets
          .filter(preset => preset.family === family)
          .map(preset => {
            const title = t(`presets.${preset.id}`)
            return {
              value: preset.id,
              title,
              detail: t(`system.families.${preset.family}`),
              leading: (
                <MachineIconTile
                  icon={preset.icon}
                  name={title}
                />
              )
            }
          })
      )}
    />
  )
}

/** One layer more for each larger machine. */
const sizeIcons = {
  small: <IconStack />,
  medium: <IconStack2 />,
  large: <IconStack3 />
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
    <div className='@container/sizes grid gap-5'>
      <ChoiceTiles<MachineSize>
        label={t('title')}
        value={draft.size}
        onValueChange={size => {
          if (size === 'custom') onChange({ ...draft, size })
          else onChange({ ...draft, size, ...sizes[size] })
        }}
        className={sizeGridClassName}
        options={[
          ...(['small', 'medium', 'large'] as const).map(size => ({
            value: size,
            title: t(size),
            leading: sizeIcons[size],
            badge:
              size === 'medium' ? (
                <Badge className='hidden shrink-0 @min-[15rem]/tile:inline-flex'>{t('recommended')}</Badge>
              ) : null,
            detail: t('spec', { vcpus: sizes[size].vcpus, memory: memoryText(sizes[size].memoryMib) }),
            disabled: !fits(sizes[size])
          })),
          {
            value: 'custom' as const,
            title: t('custom'),
            leading: <IconAdjustmentsHorizontal />,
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
              unit='GiB'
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
              {volume.capacityBytes ? ` · ${formatMemorySize(volume.capacityBytes, locale)}` : ''}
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
              free: formatMemorySize(pool.availableBytes, locale)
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
  <FormField
    layout='horizontal'
    label={label}
    description={description}
  >
    <Switch
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
    />
  </FormField>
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
            labelAction={
              <NewPoolShortcut
                options={options}
                onCreated={poolUuid => setDisk({ poolUuid })}
              />
            }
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
              unit='GiB'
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
              labelAction={
                <UploadImageShortcut
                  options={options}
                  poolUuid={disk.poolUuid}
                  onUploaded={volume => setDisk({ volume })}
                />
              }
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
                labelAction={
                  <NewPoolShortcut
                    options={options}
                    onCreated={poolUuid => setDisk({ poolUuid })}
                  />
                }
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
              detail: t(`mode.${mode}Description`),
              leading: mode === 'linked' ? <IconLink /> : <IconCopy />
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
                unit='GiB'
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

type RecipeSectionsProps = {
  draft: RecipeDraft
  options: VirtualMachineCreationOptions
  forTemplate?: boolean
  problems: Partial<Record<'disk' | 'hardware' | 'network', DraftProblem>>
  onChange: (draft: RecipeDraft) => void
}

const TilesSkeleton = ({ count, className }: { count: number; className: string }) => (
  <div className={cn('grid gap-3', className)}>
    {Array.from({ length: count }, (_, index) => (
      <Skeleton
        key={index}
        className='h-16 rounded-control'
      />
    ))}
  </div>
)

const ControlSkeleton = () => <Skeleton className='h-9 w-full rounded-control touch:h-11' />

/** The sections before the agent has said what it offers: their titles and fields, with the choices still to come. */
const RecipeSectionsLoading = () => {
  const t = useTranslations('virtualMachines.provisioning')
  return (
    <>
      <Section
        surface='panel'
        title={t('system.title')}
        description={t('system.description')}
      >
        <TilesSkeleton
          count={12}
          className={systemGridClassName}
        />
      </Section>
      <Section
        surface='panel'
        title={t('size.title')}
        description={t('size.description')}
      >
        <div className='@container/sizes'>
          <TilesSkeleton
            count={4}
            className={sizeGridClassName}
          />
        </div>
      </Section>
      <Section
        surface='panel'
        title={t('disk.title')}
        description={t('disk.description')}
      >
        <div className='grid gap-5'>
          <Skeleton className='h-9 w-72 max-w-full rounded-control touch:h-11' />
          <div className={formGridClassName}>
            <FormField
              layout='vertical'
              label={t('disk.pool')}
            >
              <ControlSkeleton />
            </FormField>
            <FormField
              layout='vertical'
              label={t('disk.size')}
            >
              <ControlSkeleton />
            </FormField>
          </div>
        </div>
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
          >
            <ControlSkeleton />
          </FormField>
        </div>
      </Section>
      <Section
        surface='panel'
        title={t('network.title')}
      >
        <Skeleton className='h-16 rounded-control' />
      </Section>
      <Section
        surface='panel'
        title={t('advanced.title')}
        description={t('advanced.description')}
        collapsible
      >
        <Skeleton className='h-40 rounded-control' />
      </Section>
    </>
  )
}

const RecipeSections = ({ draft, options, forTemplate = false, problems, onChange }: RecipeSectionsProps) => {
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
    <>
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
            labelAction={
              <UploadImageShortcut
                options={options}
                poolUuid={draft.disk.poolUuid}
                onUploaded={cdrom => onChange({ ...draft, cdrom })}
              />
            }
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
        <NetworkPicker
          draft={draft}
          options={options}
          forTemplate={forTemplate}
          problems={{
            address: problems.network === 'macInvalid' ? undefined : problemText(problems.network),
            mac: problems.network === 'macInvalid' ? problemText(problems.network) : undefined
          }}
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
    </>
  )
}

/**
 * The hardware of a new machine or template: system, size, disk, installation image and network in plain terms, and
 * every libvirt detail under Advanced, closed until asked for. What comes before it stays in place while the hardware
 * waits for what the agent offers.
 */
export const RecipeForm = ({
  leading,
  trouble,
  draft,
  options,
  ...sections
}: Omit<RecipeSectionsProps, 'draft' | 'options'> & {
  /** Sections that come before the system, such as the name. */
  leading?: ReactNode
  /** Why there is nothing to choose from. It leads the form. */
  trouble?: ReactNode
  draft: RecipeDraft | null
  options: VirtualMachineCreationOptions | undefined
}) => (
  // A grid would not let the empty transition give its gap back.
  <div className='flex min-w-0 flex-col gap-5'>
    <DiffuseTransition
      state={trouble ? 'trouble' : null}
      gap='1.25rem'
    >
      {trouble}
    </DiffuseTransition>
    {leading}
    {draft && options ? (
      <RecipeSections
        {...sections}
        draft={draft}
        options={options}
      />
    ) : null}
    {!draft && !trouble ? <RecipeSectionsLoading /> : null}
  </div>
)
