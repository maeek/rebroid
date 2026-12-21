'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { resourceLimits } from './definition-draft'

type Props = {
  title: string
  hint: string
  label: string
  value: number | null
  capacity?: number | null
  disabled: boolean
  onChange: (count: number) => void
}

function tileLayout(count: number) {
  if (count <= 8) return { columns: 8, side: 44 }
  if (count <= 16) return { columns: 8, side: 40 }
  if (count <= 32) return { columns: 8, side: 36 }
  if (count <= 64) return { columns: 16, side: 32 }
  if (count <= 128) return { columns: 16, side: 26 }
  if (count <= 256) return { columns: 32, side: 22 }
  return { columns: 32, side: 20 }
}

export function CpuGrid({ title, hint, label, value, capacity, disabled, onChange }: Props) {
  const name = useId()
  const t = useTranslations('virtualMachines.machine.devices.editor')
  const [preview, setPreview] = useState<number | null>(null)
  const selected = Number.isInteger(value) ? (value ?? 0) : 0
  const count = Math.min(resourceLimits.vcpus.max, Math.max(8, capacity ?? 0, selected))
  const { columns, side } = tileLayout(count)
  const dense = count > 64
  const columnWidth = `calc((100% - ${(columns - 1) * 4}px) / ${columns})`
  const minWidth = `max(${Math.min(side, 28)}px, ${columnWidth})`
  return (
    <div className='grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3'>
      <div className='grid gap-1'>
        <div className='flex items-baseline gap-3'>
          <p className='text-sm font-medium touch:text-base'>{title}</p>
          <span className='text-xs tabular-nums text-foreground-muted'>
            {preview ?? (selected || '—')} {'vCPU'}
          </span>
        </div>
        <p className='text-xs leading-relaxed text-foreground-muted touch:text-sm'>{hint}</p>
      </div>
      <div
        role='radiogroup'
        aria-label={label}
        onPointerLeave={() => setPreview(null)}
        className='grid max-h-[28rem] max-w-full gap-1 overflow-auto'
        style={{
          width: `${columns * (side + 4) - 4}px`,
          gridTemplateColumns: `repeat(auto-fit, minmax(${minWidth}, 1fr))`
        }}
      >
        {Array.from({ length: count }, (_, i) => {
          const n = i + 1
          return (
            <label
              key={n}
              title={`${n} vCPU`}
              onPointerEnter={ev => {
                if (!disabled && ev.pointerType === 'mouse') setPreview(n)
              }}
              className={cn(
                'relative grid aspect-square cursor-pointer place-items-center rounded-[4px] text-xs font-medium tabular-nums ring-inset has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 motion-safe:transition-colors motion-safe:duration-100 has-focus-visible:outline-foreground',
                disabled && 'cursor-default opacity-60',
                n <= selected
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-control-hover text-foreground ring-1 ring-control-border',
                preview !== null &&
                  ((n > selected && n <= preview) || (n <= selected && n > preview)) &&
                  'bg-primary/35 text-foreground ring-1 ring-primary/40'
              )}
            >
              <input
                type='radio'
                name={name}
                aria-label={`${n} vCPU`}
                value={n}
                checked={selected === n}
                disabled={disabled}
                onChange={() => onChange(n)}
                onKeyDown={() => setPreview(null)}
                className='absolute inset-0 size-full cursor-inherit opacity-0'
              />
              {dense ? null : n}
            </label>
          )
        })}
      </div>
      <div className='flex flex-wrap gap-x-5 gap-y-2 text-xs text-foreground-muted'>
        <span className='flex items-center gap-2'>
          <span className='size-3 rounded-sm bg-primary' />
          {t('allocated', { count: String(Math.max(0, Math.min(count, selected))) })}
        </span>
        <span className='flex items-center gap-2'>
          <span className='size-3 rounded-sm bg-control-hover ring-1 ring-control-border' />
          {t('available', { count: String(count - Math.max(0, Math.min(count, selected))) })}
        </span>
      </div>
    </div>
  )
}
