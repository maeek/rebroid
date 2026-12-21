'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { focusRingClassName } from '@/components/ui/surface'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { cpuListText } from './tuning-model'

/** One row of the grid: a virtual CPU, QEMU's emulator threads or an I/O thread. */
export type CpuPinRow = {
  id: string
  label: string
  /** The host CPUs the row may run on; empty means any. */
  cpus: number[]
  /** The host CPU the row last ran on, for a running vCPU. */
  runningOn?: number | null
  /** What the row stands for, when its label does not say. */
  hint?: string
}

/**
 * Which host CPUs each virtual CPU and thread may run on, as a matrix: one row per vCPU or thread, one column per
 * host CPU. Click a cell to toggle it, or drag across cells to paint several. A row with no CPU marked may run on any
 * CPU. A ring marks the CPU a running vCPU last ran on.
 */
export const CpuPinGrid = ({
  rows,
  cpuCount,
  onlineCpus,
  disabled,
  onChange
}: {
  rows: CpuPinRow[]
  cpuCount: number
  onlineCpus: readonly number[]
  disabled?: boolean
  onChange: (id: string, cpus: number[]) => void
}) => {
  const t = useTranslations('virtualMachines.machine.tuning.pinning')
  const online = new Set(onlineCpus)
  const cpus = Array.from({ length: cpuCount }, (_, cpu) => cpu)
  // While dragging: whether cells are being turned on or off, and the rows' CPUs as painted so far.
  const painting = useRef<{ on: boolean; rows: Map<string, Set<number>> } | null>(null)

  useEffect(() => {
    const stop = () => {
      painting.current = null
    }
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [])

  /** A row that may run anywhere starts from no CPU, so the first cell picked is the only one. */
  const isAny = (row: CpuPinRow) => row.cpus.length === 0 || row.cpus.length === cpuCount

  const paint = (row: CpuPinRow, cpu: number, on: boolean) => {
    const state = painting.current
    const current = state?.rows.get(row.id) ?? new Set(isAny(row) ? [] : row.cpus)
    if (on) current.add(cpu)
    else current.delete(cpu)
    state?.rows.set(row.id, current)
    onChange(
      row.id,
      [...current].sort((a, b) => a - b)
    )
  }

  const showsRunning = rows.some(row => row.runningOn !== undefined && row.runningOn !== null)
  const showsOffline = cpus.some(cpu => !online.has(cpu))
  return (
    <div className='grid min-w-0 gap-3'>
      <div className='min-w-0 overflow-x-auto pb-1'>
        <table
          className='border-separate border-spacing-[3px] select-none'
          aria-label={t('label')}
        >
          <thead>
            <tr>
              <th
                scope='col'
                className='sticky left-0 z-10 bg-surface-editor pr-3 text-left text-xs font-medium text-foreground-muted'
              >
                <span className='sr-only'>{t('thread')}</span>
              </th>
              {cpus.map(cpu => (
                <th
                  key={cpu}
                  scope='col'
                  className={cn(
                    'w-6 min-w-6 text-center font-mono text-[0.65rem] font-normal text-foreground-muted tabular-nums',
                    !online.has(cpu) && 'opacity-40'
                  )}
                >
                  {cpu}
                </th>
              ))}
              <th
                scope='col'
                className='pl-3 text-left text-xs font-medium text-foreground-muted'
              >
                {t('allowed')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const pinned = new Set(row.cpus)
              const any = isAny(row)
              return (
                <tr key={row.id}>
                  <th
                    scope='row'
                    className='sticky left-0 z-10 bg-surface-editor pr-3 text-left text-xs font-medium whitespace-nowrap'
                  >
                    {row.hint ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type='button'
                            className={cn(
                              'cursor-help rounded-sm font-medium underline decoration-foreground-muted/60 decoration-dotted underline-offset-4',
                              focusRingClassName
                            )}
                          >
                            {row.label}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>{row.hint}</TooltipContent>
                      </Tooltip>
                    ) : (
                      row.label
                    )}
                  </th>
                  {cpus.map(cpu => {
                    const on = !any && pinned.has(cpu)
                    const here = row.runningOn === cpu
                    const offline = !online.has(cpu)
                    return (
                      <td key={cpu}>
                        <button
                          type='button'
                          aria-label={t('cell', { row: row.label, cpu })}
                          aria-pressed={on}
                          disabled={disabled || offline}
                          onPointerDown={event => {
                            if (event.button !== 0) return
                            event.preventDefault()
                            painting.current = { on: !on, rows: new Map() }
                            paint(row, cpu, !on)
                          }}
                          onPointerEnter={() => {
                            if (painting.current) paint(row, cpu, painting.current.on)
                          }}
                          onKeyDown={event => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              paint(row, cpu, !on)
                            }
                          }}
                          className={cn(
                            'relative block size-6 rounded-[0.35rem] transition-colors',
                            on ? 'bg-primary hover:bg-primary/85' : 'bg-surface-band hover:bg-control-hover',
                            any && !offline && 'bg-primary/12',
                            offline && 'cursor-not-allowed bg-surface-band/40',
                            focusRingClassName
                          )}
                        >
                          {here ? (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className='absolute inset-1 rounded-full ring-2 ring-success ring-inset' />
                              </TooltipTrigger>
                              <TooltipContent>{t('runningOn', { row: row.label, cpu })}</TooltipContent>
                            </Tooltip>
                          ) : null}
                        </button>
                      </td>
                    )
                  })}
                  <td className='pl-3 font-mono text-xs whitespace-nowrap text-foreground-muted'>
                    {any ? t('any') : cpuListText(row.cpus)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <ul
        aria-label={t('legend.label')}
        className='flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-foreground-muted'
      >
        <li className='flex items-center gap-2'>
          <span className='size-3.5 rounded-[0.25rem] bg-primary' />
          {t('legend.pinned')}
        </li>
        <li className='flex items-center gap-2'>
          <span className='size-3.5 rounded-[0.25rem] bg-primary/12 ring-1 ring-primary/25 ring-inset' />
          {t('legend.any')}
        </li>
        {showsRunning ? (
          <li className='flex items-center gap-2'>
            <span className='grid size-3.5 place-items-center rounded-[0.25rem] bg-surface-band'>
              <span className='size-2.5 rounded-full ring-[1.5px] ring-success ring-inset' />
            </span>
            {t('legend.running')}
          </li>
        ) : null}
        {showsOffline ? (
          <li className='flex items-center gap-2'>
            <span className='size-3.5 rounded-[0.25rem] bg-surface-band/40' />
            {t('legend.offline')}
          </li>
        ) : null}
      </ul>
    </div>
  )
}
