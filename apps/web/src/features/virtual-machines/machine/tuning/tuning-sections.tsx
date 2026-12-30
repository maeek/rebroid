'use client'

import { useId, type ReactNode } from 'react'
import { IconArrowsShuffle, IconBolt, IconPlus, IconWorld, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FieldValidation } from '@/components/ui/field-validation'
import { Notice } from '@/components/ui/notice'
import { NumberInput } from '@/components/ui/number-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Slider } from '@/components/ui/slider'
import {
  chosenSurfaceClassName,
  controlHoverClassName,
  controlSurfaceClassName,
  focusRingClassName
} from '@/components/ui/surface'
import { useFailureText } from '@/hooks/use-failure-text'
import { formatBytes } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import { SettingsBlock, SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { CpuPinGrid, type CpuPinRow } from './cpu-pin-grid'
import {
  lifecycleEvents,
  memoryLimitKeys,
  rateKey,
  tuningRanges,
  type BandwidthDraft,
  type LifecycleAction,
  type NumaMode,
  type TuningDraft,
  type TuningProblems
} from './tuning-model'
import type { TuningEditor } from './use-tuning-draft'

const MiB = 1024
const lifecycleChoices: Record<(typeof lifecycleEvents)[number], LifecycleAction[]> = {
  poweroff: ['destroy', 'restart', 'rename-restart', 'preserve'],
  reboot: ['destroy', 'restart', 'rename-restart', 'preserve'],
  crash: ['destroy', 'restart', 'rename-restart', 'preserve', 'coredump-destroy', 'coredump-restart']
}
const numaModes: NumaMode[] = ['strict', 'preferred', 'interleave', 'restrictive']

/** A whole number typed in a field; empty is null. */
const wholeOrNull = (text: string) => {
  if (text.trim() === '') return null
  const value = Number(text)
  return Number.isFinite(value) ? Math.round(value) : null
}

/** The text of what is wrong with a field; undefined when nothing is. */
const useProblemText = (problems: TuningProblems) => {
  const t = useTranslations('virtualMachines.machine.tuning')
  return (key: string) => {
    const problem = problems[key]
    if (!problem) return undefined
    return problem === 'no-nodes' ? t('noNodes') : t('outOfRange', problem)
  }
}

/** Marks a section whose changes reach the running machine at once, unlike the rest of the hardware. */
const LiveBadge = ({ live }: { live: boolean }) => {
  const t = useTranslations('virtualMachines.machine.tuning')
  if (!live) return null
  return (
    <Badge
      variant='success'
      icon={<IconBolt className='size-3' />}
    >
      {t('appliesNow')}
    </Badge>
  )
}

const Refused = ({ codes }: { codes: string[] }) => {
  const t = useTranslations('virtualMachines.machine.tuning')
  if (codes.length === 0) return null
  const text = (code: string) =>
    code === 'cpus_out_of_range' || code === 'unknown_device' ? t(`refusals.${code}`) : t('refusals.value_out_of_range')
  return (
    <SettingsBlock>
      <Notice
        tone='danger'
        title={t('refused')}
        description={[...new Set(codes.map(text))].join(' ')}
      />
    </SettingsBlock>
  )
}

/**
 * Renders a section's fields once the tuning is read, a placeholder before, and why it could not be read with a
 * retry. A failed read leaves the rest of the hardware editor usable.
 */
const TuningSection = ({
  editor,
  title,
  description,
  errors,
  children
}: {
  editor: TuningEditor
  title: string
  description?: string
  errors: string[]
  children: (draft: TuningDraft, tuning: NonNullable<TuningEditor['tuning']>) => ReactNode
}) => {
  const t = useTranslations('virtualMachines.machine.tuning')
  const failureText = useFailureText()
  const { query, draft, tuning } = editor
  let body: ReactNode
  if (draft && tuning) body = children(draft, tuning)
  else if (query.isError) {
    body = (
      <SettingsBlock>
        <Notice
          tone='warning'
          title={t('unavailable')}
          description={failureText.message(query.error)}
          retry={{ onRetry: () => void query.refetch(), pending: query.isFetching }}
        />
      </SettingsBlock>
    )
  } else {
    body = (
      <SettingsBlock>
        <Skeleton className='h-24' />
      </SettingsBlock>
    )
  }
  return (
    <SettingsSection
      title={title}
      description={description}
      actions={<LiveBadge live={editor.live} />}
    >
      <Refused codes={errors} />
      {body}
    </SettingsSection>
  )
}

const rowId = {
  vcpu: (vcpu: number) => `vcpu:${vcpu}`,
  iothread: (id: number) => `iothread:${id}`,
  emulator: 'emulator'
}

/** Where each virtual CPU and QEMU thread may run, and how much host CPU time the machine gets. */
export const ProcessorTuning = ({ editor, disabled }: { editor: TuningEditor; disabled: boolean }) => {
  const t = useTranslations('virtualMachines.machine.tuning')
  const { update, live } = editor
  const problemText = useProblemText(editor.problems)
  return (
    <>
      <TuningSection
        editor={editor}
        title={t('sections.pinning')}
        description={t(live ? 'pinning.hintLive' : 'pinning.hint')}
        errors={editor.errorsFor('vcpuPins', 'emulatorPin', 'iothreadPins', 'addIothreads', 'removeIothreads')}
      >
        {(draft, tuning) => {
          const online = tuning.host.onlineCpus
          const vcpuCount = draft.vcpus ?? 0
          const placement = new Map(tuning.vcpuPlacement?.map(entry => [entry.vcpu, entry.cpu]) ?? [])
          const rows: CpuPinRow[] = [
            ...Array.from({ length: vcpuCount }, (_, vcpu) => ({
              id: rowId.vcpu(vcpu),
              label: t('pinning.vcpu', { number: vcpu }),
              cpus: draft.vcpuPins[vcpu] ?? [],
              runningOn: placement.get(vcpu) ?? null
            })),
            {
              id: rowId.emulator,
              label: t('pinning.emulator'),
              hint: t('pinning.emulatorHint'),
              cpus: draft.emulatorPin
            },
            ...draft.iothreads.map(id => ({
              id: rowId.iothread(id),
              label: t('pinning.iothread', { number: id }),
              hint: t('pinning.iothreadHint'),
              cpus: draft.iothreadPins[id] ?? []
            }))
          ]
          const setRow = (id: string, cpus: number[]) =>
            update(current => {
              if (id === rowId.emulator) return { ...current, emulatorPin: cpus }
              const [kind, number] = id.split(':')
              if (kind === 'vcpu') return { ...current, vcpuPins: { ...current.vcpuPins, [Number(number)]: cpus } }
              return { ...current, iothreadPins: { ...current.iothreadPins, [Number(number)]: cpus } }
            })
          const nextIothread = Math.max(0, ...draft.iothreads) + 1
          return (
            <>
              <SettingsBlock className='grid gap-3'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <p className='text-xs text-foreground-muted'>
                    {t('pinning.host', { cpus: tuning.host.cpuCount, online: online.length })}
                  </p>
                  <div className='flex flex-wrap gap-2'>
                    <Button
                      type='button'
                      size='sm'
                      variant='secondary'
                      disabled={disabled || online.length === 0}
                      onClick={() =>
                        update(current => ({
                          ...current,
                          vcpuPins: Object.fromEntries(
                            Array.from({ length: vcpuCount }, (_, vcpu) => [vcpu, [online[vcpu % online.length]]])
                          )
                        }))
                      }
                    >
                      <IconArrowsShuffle className='size-4' />
                      {t('pinning.spread')}
                    </Button>
                    <Button
                      type='button'
                      size='sm'
                      variant='ghost'
                      disabled={disabled}
                      onClick={() =>
                        update(current => ({
                          ...current,
                          vcpuPins: Object.fromEntries(Array.from({ length: vcpuCount }, (_, vcpu) => [vcpu, []])),
                          emulatorPin: [],
                          iothreadPins: Object.fromEntries(current.iothreads.map(id => [id, []]))
                        }))
                      }
                    >
                      <IconWorld className='size-4' />
                      {t('pinning.release')}
                    </Button>
                  </div>
                </div>
                <CpuPinGrid
                  rows={rows}
                  cpuCount={tuning.host.cpuCount}
                  onlineCpus={online}
                  disabled={disabled}
                  onChange={setRow}
                />
              </SettingsBlock>
              <SettingsField
                label={t('fields.iothreads')}
                description={t('fields.iothreadsHint')}
                wide
              >
                <div className='flex flex-wrap items-center justify-end gap-1.5'>
                  {draft.iothreads.map(id => (
                    <span
                      key={id}
                      className='inline-flex h-7 items-center gap-1 rounded-full bg-surface-band pr-1 pl-3 text-xs'
                    >
                      {t('pinning.iothread', { number: id })}
                      <button
                        type='button'
                        disabled={disabled}
                        aria-label={t('fields.removeIothread', { number: id })}
                        className={cn(
                          'grid size-5 place-items-center rounded-full hover:bg-control-hover',
                          focusRingClassName
                        )}
                        onClick={() =>
                          update(current => ({ ...current, iothreads: current.iothreads.filter(item => item !== id) }))
                        }
                      >
                        <IconX className='size-3' />
                      </button>
                    </span>
                  ))}
                  <Button
                    type='button'
                    size='sm'
                    variant='secondary'
                    disabled={disabled}
                    onClick={() => update(current => ({ ...current, iothreads: [...current.iothreads, nextIothread] }))}
                  >
                    <IconPlus className='size-4' />
                    {t('fields.addIothread')}
                  </Button>
                </div>
              </SettingsField>
            </>
          )
        }}
      </TuningSection>
      <TuningSection
        editor={editor}
        title={t('sections.scheduling')}
        description={t('sections.schedulingHint')}
        errors={editor.errorsFor('scheduler')}
      >
        {draft => (
          <>
            <SettingsField
              label={t('fields.cpuShares')}
              description={t('fields.cpuSharesHint')}
              error={problemText('cpuShares')}
            >
              <NumberInput
                aria-label={t('fields.cpuShares')}
                unit={t('fields.weightUnit')}
                className='w-36'
                {...tuningRanges.cpuShares}
                placeholder='1024'
                disabled={disabled}
                value={draft.cpuShares ?? ''}
                onChange={event => update(current => ({ ...current, cpuShares: wholeOrNull(event.target.value) }))}
              />
            </SettingsField>
            <SettingsField
              label={t('fields.cpuCap')}
              description={t('fields.cpuCapHint')}
              error={problemText('vcpuCapPercent')}
            >
              <NumberInput
                aria-label={t('fields.cpuCap')}
                unit='%'
                {...tuningRanges.vcpuCapPercent}
                placeholder={t('noLimit')}
                className='w-36'
                disabled={disabled}
                value={draft.vcpuCapPercent ?? ''}
                onChange={event => update(current => ({ ...current, vcpuCapPercent: wholeOrNull(event.target.value) }))}
              />
            </SettingsField>
          </>
        )}
      </TuningSection>
    </>
  )
}

/** Memory the running guest has now, limits on what the host gives it, and where it comes from. */
export const MemoryTuning = ({ editor, disabled }: { editor: TuningEditor; disabled: boolean }) => {
  const t = useTranslations('virtualMachines.machine.tuning')
  const { update, live } = editor
  const problemText = useProblemText(editor.problems)
  const nodesErrorId = useId()
  return (
    <TuningSection
      editor={editor}
      title={t('sections.memory')}
      description={t('sections.memoryHint')}
      errors={editor.errorsFor('memoryKib', 'memoryStatsPeriod', 'memoryLimits', 'numa')}
    >
      {(draft, tuning) => {
        const balloon = tuning.balloon.live
        const maximumMiB = balloon ? Math.floor(balloon.maximumKib / MiB) : null
        const currentMiB = draft.memoryKib === null ? null : Math.round(draft.memoryKib / MiB)
        const cells = tuning.host.numaCells
        return (
          <>
            {live && maximumMiB !== null && currentMiB !== null ? (
              <SettingsBlock className='grid gap-3'>
                <div className='flex flex-wrap items-baseline justify-between gap-2'>
                  <div className='grid gap-0.5'>
                    <p className='text-sm font-medium'>{t('fields.balloon')}</p>
                    <p className='text-xs text-foreground-muted'>{t('fields.balloonHint')}</p>
                  </div>
                  <p className='text-sm tabular-nums'>
                    <span className='font-medium'>{formatBytes(currentMiB * MiB * MiB)}</span>
                    <span className='text-foreground-muted'> / {formatBytes(maximumMiB * MiB * MiB)}</span>
                  </p>
                </div>
                <Slider
                  aria-label={t('fields.balloon')}
                  min={Math.min(256, maximumMiB)}
                  max={maximumMiB}
                  step={64}
                  disabled={disabled}
                  value={[currentMiB]}
                  onValueChange={([value]) => update(current => ({ ...current, memoryKib: value * MiB }))}
                />
              </SettingsBlock>
            ) : null}
            {memoryLimitKeys.map(key => (
              <SettingsField
                key={key}
                label={t(`fields.limits.${key}`)}
                description={t(`fields.limits.${key}Hint`)}
                error={problemText(`memoryLimits.${key}`)}
              >
                <NumberInput
                  aria-label={t(`fields.limits.${key}`)}
                  unit='MiB'
                  {...tuningRanges.memoryLimitMiB}
                  placeholder={t('noLimit')}
                  className='w-40'
                  disabled={disabled}
                  value={draft.memoryLimits[key] === null ? '' : Math.round((draft.memoryLimits[key] ?? 0) / MiB)}
                  onChange={event => {
                    const value = wholeOrNull(event.target.value)
                    update(current => ({
                      ...current,
                      memoryLimits: { ...current.memoryLimits, [key]: value === null ? null : value * MiB }
                    }))
                  }}
                />
              </SettingsField>
            ))}
            <SettingsField
              label={t('fields.statsPeriod')}
              description={t('fields.statsPeriodHint')}
              error={problemText('memoryStatsPeriod')}
            >
              <NumberInput
                aria-label={t('fields.statsPeriod')}
                unit='s'
                {...tuningRanges.memoryStatsPeriod}
                placeholder={t('off')}
                className='w-32'
                disabled={disabled}
                value={draft.memoryStatsPeriod || ''}
                onChange={event =>
                  update(current => ({ ...current, memoryStatsPeriod: wholeOrNull(event.target.value) ?? 0 }))
                }
              />
            </SettingsField>
            {cells.length > 1 ? (
              <>
                <SettingsField
                  label={t('fields.numaMode')}
                  description={t(`numaModes.${draft.numaMode ?? 'strict'}`)}
                >
                  <Select
                    value={draft.numaMode ?? ''}
                    disabled={disabled}
                    onValueChange={value => update(current => ({ ...current, numaMode: value as NumaMode }))}
                  >
                    <SelectTrigger className='w-44'>
                      <SelectValue placeholder={t('notSet')} />
                    </SelectTrigger>
                    <SelectContent>
                      {numaModes.map(mode => (
                        <SelectItem
                          key={mode}
                          value={mode}
                        >
                          {t(`numaModeLabels.${mode}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </SettingsField>
                <SettingsBlock className='grid gap-3'>
                  <div className='grid gap-0.5'>
                    <p className='text-sm font-medium'>{t('fields.numaNodes')}</p>
                    <p className='text-xs text-foreground-muted'>{t('fields.numaNodesHint')}</p>
                  </div>
                  <div
                    role='group'
                    aria-label={t('fields.numaNodes')}
                    aria-describedby={editor.problems.numaNodes ? nodesErrorId : undefined}
                    className='grid gap-2 sm:grid-cols-2 lg:grid-cols-4'
                  >
                    {cells.map(cell => {
                      const chosen = draft.numaNodes.includes(cell.cell)
                      return (
                        <button
                          key={cell.cell}
                          type='button'
                          aria-pressed={chosen}
                          disabled={disabled}
                          onClick={() =>
                            update(current => ({
                              ...current,
                              numaNodes: chosen
                                ? current.numaNodes.filter(node => node !== cell.cell)
                                : [...current.numaNodes, cell.cell].sort((a, b) => a - b)
                            }))
                          }
                          className={cn(
                            controlSurfaceClassName,
                            controlHoverClassName,
                            chosenSurfaceClassName,
                            'grid gap-1 rounded-control p-3 text-left transition-colors',
                            focusRingClassName
                          )}
                        >
                          <span className='text-sm font-medium'>{t('fields.numaNode', { number: cell.cell })}</span>
                          <span className='text-xs text-foreground-muted'>
                            {t('fields.numaFree', { free: formatBytes(cell.freeBytes) })}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                  {editor.problems.numaNodes ? (
                    <FieldValidation
                      id={nodesErrorId}
                      error={problemText('numaNodes')}
                    />
                  ) : null}
                </SettingsBlock>
              </>
            ) : null}
          </>
        )
      }}
    </TuningSection>
  )
}

const RateInputs = ({
  label,
  rate,
  errorOf,
  disabled,
  onChange
}: {
  label: string
  /** What is wrong with a part of the rate; undefined when nothing is. */
  errorOf: (part: 'average' | 'peak' | 'burst') => string | undefined
  rate: BandwidthDraft
  disabled: boolean
  onChange: (rate: BandwidthDraft) => void
}) => {
  const t = useTranslations('virtualMachines.machine.tuning.shaping')
  const errorId = useId()
  const set = (key: 'average' | 'peak' | 'burst', text: string) => {
    const value = wholeOrNull(text)
    if (key === 'average' && value === null) {
      onChange(null)
      return
    }
    onChange({ average: rate?.average ?? 1, peak: rate?.peak ?? 0, burst: rate?.burst ?? 0, [key]: value ?? 0 })
  }
  /** A peak or burst of 0 is not set. An average has to be set. */
  const shown = (key: 'average' | 'peak' | 'burst') => {
    if (!rate) return ''
    return key === 'average' ? rate.average : rate[key] || ''
  }
  return (
    <SettingsField
      label={label}
      description={rate ? t('limited') : t('unlimited')}
      wide
    >
      <div className='grid w-full grid-cols-3 gap-2 sm:w-[29rem]'>
        {(['average', 'peak', 'burst'] as const).map(key => {
          const error = errorOf(key)
          return (
            <div
              key={key}
              className='min-w-0'
            >
              <label className='grid min-w-0 gap-1'>
                <span className='px-1 text-xs text-foreground-muted'>{t(key)}</span>
                <NumberInput
                  aria-label={`${label}: ${t(key)}`}
                  unit={key === 'burst' ? 'KiB' : 'KiB/s'}
                  placeholder={key === 'average' ? t('unlimited') : '—'}
                  {...tuningRanges[key]}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${errorId}-${key}` : undefined}
                  className='w-full'
                  disabled={disabled || (key !== 'average' && !rate)}
                  value={shown(key)}
                  onChange={event => set(key, event.target.value)}
                />
              </label>
              {error ? (
                <FieldValidation
                  id={`${errorId}-${key}`}
                  error={error}
                />
              ) : null}
            </div>
          )
        })}
      </div>
    </SettingsField>
  )
}

/** Rate limits of one network interface, in its device details. */
export const InterfaceBandwidth = ({
  editor,
  mac,
  disabled
}: {
  editor: TuningEditor
  mac: string
  disabled: boolean
}) => {
  const t = useTranslations('virtualMachines.machine.tuning')
  const problemText = useProblemText(editor.problems)
  return (
    <TuningSection
      editor={editor}
      title={t('sections.shaping')}
      description={t('sections.shapingHint')}
      errors={editor.errorsFor('interfaces')}
    >
      {draft => {
        const key = Object.keys(draft.interfaces).find(item => item.toLowerCase() === mac.toLowerCase())
        if (!key)
          return <SettingsBlock className='text-sm text-foreground-muted'>{t('shaping.notFound')}</SettingsBlock>
        const value = draft.interfaces[key]
        const set = (direction: 'inbound' | 'outbound', rate: BandwidthDraft) =>
          editor.update(current => ({
            ...current,
            interfaces: { ...current.interfaces, [key]: { ...current.interfaces[key], [direction]: rate } }
          }))
        return (
          <>
            <RateInputs
              label={t('shaping.inbound')}
              rate={value.inbound}
              errorOf={part => problemText(rateKey(key, 'inbound', part))}
              disabled={disabled}
              onChange={rate => set('inbound', rate)}
            />
            <RateInputs
              label={t('shaping.outbound')}
              rate={value.outbound}
              errorOf={part => problemText(rateKey(key, 'outbound', part))}
              disabled={disabled}
              onChange={rate => set('outbound', rate)}
            />
          </>
        )
      }}
    </TuningSection>
  )
}

/** What happens when the guest powers off, reboots or crashes. */
export const GuestEvents = ({ editor, disabled }: { editor: TuningEditor; disabled: boolean }) => {
  const t = useTranslations('virtualMachines.machine.tuning')
  return (
    <TuningSection
      editor={editor}
      title={t('sections.events')}
      description={t('sections.eventsHint')}
      errors={editor.errorsFor('lifecycle')}
    >
      {draft => (
        <>
          {lifecycleEvents.map(event => (
            <SettingsField
              key={event}
              label={t(`events.${event}`)}
            >
              <Select
                value={draft.lifecycle[event] ?? ''}
                disabled={disabled}
                onValueChange={value =>
                  editor.update(current => ({
                    ...current,
                    lifecycle: { ...current.lifecycle, [event]: value as LifecycleAction }
                  }))
                }
              >
                <SelectTrigger className='w-64'>
                  <SelectValue placeholder={t('notSet')} />
                </SelectTrigger>
                <SelectContent>
                  {lifecycleChoices[event].map(action => (
                    <SelectItem
                      key={action}
                      value={action}
                    >
                      {t(`actions.${action}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingsField>
          ))}
        </>
      )}
    </TuningSection>
  )
}
