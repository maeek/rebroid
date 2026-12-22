'use client'

import type { ReactNode } from 'react'
import {
  IconAlertTriangle,
  IconChevronRight,
  IconClockHour4,
  IconCpu,
  IconDatabase,
  IconDeviceDesktop,
  IconExternalLink,
  IconNetwork,
  IconServerCog,
  IconSettings,
  IconStack2,
  IconPlayerPlay,
  type Icon
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { StatusDot, type StatusDotTone } from '@/components/ui/status-dot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { deviceCategories, type DeviceCategory } from '../domain-facts'
import type { HardwareRow } from './hardware-rows'
import type { InsightMarker, ResourceSection } from './insight-markers'

/** A panel of the editor's processor and memory group, or the host support panel. */
export type HardwarePanel = ResourceSection | 'host'

const panelIcons: Record<HardwarePanel, Icon> = {
  cpu: IconCpu,
  ram: IconStack2,
  boot: IconPlayerPlay,
  host: IconServerCog
}

const categoryIcons: Partial<Record<DeviceCategory, Icon>> = {
  storage: IconDatabase,
  network: IconNetwork,
  display: IconDeviceDesktop
}

export type PanelEntry = {
  id: HardwarePanel
  label: string
  current: boolean
  disabled?: boolean
  marker?: InsightMarker
  /** Whether a value in the panel cannot be applied. */
  invalid?: boolean
  /** Shown on the right, such as the number of unsupported values. */
  hint?: string
}

const rowClassName =
  'flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-control bg-surface-editor px-3 py-2 text-left hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default'
const currentClassName = 'bg-primary/15 font-medium text-primary hover:bg-primary/20'

/** The draft state of a row as one dot: what a review would list for it. */
const DraftStatus = ({ row }: { row: Pick<HardwareRow, 'invalid' | 'removed' | 'added' | 'modified'> }) => {
  const t = useTranslations('virtualMachines.machine.devices.list')
  let status: { tone: StatusDotTone; label: string } | null = null
  if (row.invalid) status = { tone: 'danger', label: t('invalid') }
  else if (row.removed) status = { tone: 'neutral', label: t('removed') }
  else if (row.added) status = { tone: 'info', label: t('added') }
  else if (row.modified) status = { tone: 'warning', label: t('modified') }
  if (!status) return null
  return (
    <span
      className='inline-flex'
      title={status.label}
    >
      <StatusDot
        tone={status.tone}
        neutral='muted'
      />
      <span className='sr-only'>{status.label}</span>
    </span>
  )
}

/** What the running machine and the host say about a row: a change waiting for the next start, or an unsupported value. */
const InsightStatus = ({ marker }: { marker: InsightMarker | undefined }) => {
  const t = useTranslations('virtualMachines.machine.devices.list')
  if (!marker) return null
  return (
    <>
      {marker.unsupported.length > 0 ? (
        <span
          className='inline-flex text-warning'
          title={t('unsupported')}
        >
          <IconAlertTriangle className='size-3.5' />
          <span className='sr-only'>{t('unsupported')}</span>
        </span>
      ) : null}
      {marker.pending ? (
        <span
          className='inline-flex text-info'
          title={t('pending')}
        >
          <IconClockHour4 className='size-3.5' />
          <span className='sr-only'>{t('pending')}</span>
        </span>
      ) : null}
    </>
  )
}

/**
 * The hardware editor's left-hand list: the filter and actions, the processor and memory panels, then the devices by
 * category. Rows carry their draft state and what the running machine and the host report about them.
 */
export const HardwareNavigation = ({
  filter,
  onFilter,
  actions,
  panels,
  onPanel,
  rows,
  isCurrent,
  onRow,
  markers
}: {
  filter: string
  onFilter: (filter: string) => void
  actions: ReactNode
  panels: readonly PanelEntry[]
  onPanel: (panel: HardwarePanel) => void
  rows: readonly HardwareRow[]
  isCurrent: (id: string) => boolean
  onRow: (id: string) => void
  markers?: ReadonlyMap<string, InsightMarker>
}) => {
  const tPage = useTranslations('virtualMachines.admin.machine.hardwarePage')
  const e = useTranslations('virtualMachines.machine.devices.editor')
  return (
    <div className='grid gap-5 text-sm'>
      <div className='grid gap-2'>
        <Input
          type='search'
          placeholder={tPage('filter')}
          aria-label={tPage('filter')}
          value={filter}
          onChange={event => onFilter(event.target.value)}
        />
        {actions}
      </div>
      {panels.length > 0 ? (
        <div className='grid gap-1'>
          <h3 className='px-2 text-xs font-medium text-foreground-muted'>{tPage('processor')}</h3>
          {panels.map(panel => {
            const PanelIcon = panelIcons[panel.id]
            return (
              <button
                key={panel.id}
                type='button'
                className={cn(rowClassName, panel.current && currentClassName)}
                aria-current={panel.current}
                disabled={panel.disabled}
                onClick={() => onPanel(panel.id)}
              >
                <PanelIcon className='size-4 shrink-0' />
                <span className='min-w-0 flex-1 truncate'>{panel.label}</span>
                {panel.hint ? <small className='text-foreground-muted'>{panel.hint}</small> : null}
                <InsightStatus marker={panel.marker} />
                <DraftStatus row={{ invalid: panel.invalid }} />
                <IconChevronRight className='size-3.5 shrink-0 text-foreground-muted' />
              </button>
            )
          })}
        </div>
      ) : null}
      {deviceCategories.map(category => {
        const list = rows.filter(row => row.category === category)
        if (!list.length) return null
        const CategoryIcon = categoryIcons[category] ?? IconSettings
        return (
          <div
            key={category}
            className='grid min-w-0 gap-1'
          >
            <h3 className='px-2 text-xs font-medium text-foreground-muted'>{tPage(`categories.${category}`)}</h3>
            {list.map(row => {
              const current = isCurrent(row.id)
              return (
                <div
                  key={row.id}
                  className='flex min-w-0 items-center'
                >
                  <button
                    type='button'
                    disabled={!row.editable}
                    aria-label={row.name}
                    aria-current={current}
                    title={[row.type, row.address, row.detail].filter(Boolean).join(' · ')}
                    onClick={() => onRow(row.id)}
                    className={cn(rowClassName, current && currentClassName, row.removed && 'line-through')}
                  >
                    <CategoryIcon className='size-4 shrink-0' />
                    <span className={cn('min-w-0 flex-1 truncate', row.mono && 'font-mono')}>{row.name}</span>
                    <small className='max-w-20 truncate text-foreground-muted'>{row.type}</small>
                    <InsightStatus marker={markers?.get(row.id)} />
                    <DraftStatus row={row} />
                    <IconChevronRight className='size-3.5 shrink-0 text-foreground-muted' />
                  </button>
                  {row.href ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Link
                          className='ms-1 inline-flex size-9 shrink-0 items-center justify-center rounded-control bg-surface-editor text-foreground-muted hover:bg-control-hover hover:text-foreground'
                          href={row.href}
                          aria-label={e('openRelated') + ' ' + (row.detail ?? row.name)}
                        >
                          <IconExternalLink className='size-4' />
                        </Link>
                      </TooltipTrigger>
                      <TooltipContent side='right'>
                        {e(row.category === 'storage' ? 'openStorage' : 'openNetwork')}
                      </TooltipContent>
                    </Tooltip>
                  ) : null}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
