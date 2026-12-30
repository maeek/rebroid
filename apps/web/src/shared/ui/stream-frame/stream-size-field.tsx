'use client'

import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { IconArrowsMaximize } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import {
  chosenSurfaceClassName,
  controlHoverClassName,
  controlSurfaceClassName,
  focusRingClassName
} from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { PanelSection } from '@/shared/ui/console-player/console-panel'
import { fixedStreamSize, streamSizes, type StreamSize } from './stream-size'

/** The longer side of the drawn screen, in pixels. */
const drawn = 30

/** Draws a screen of this shape. */
const Shape = ({ width, height }: { width: number; height: number }) => {
  const scale = drawn / Math.max(width, height)
  return (
    <span
      className='rounded-[3px] border-[1.5px] border-current'
      style={{ width: width * scale, height: height * scale }}
    />
  )
}

/** Picks the size of the container's screen by its shape. */
export const StreamSizeField = ({ value, onChange }: { value: StreamSize; onChange: (size: StreamSize) => void }) => {
  const t = useTranslations('containerScreen.size')
  return (
    <PanelSection
      title={t('label')}
      description={t(value === 'auto' ? 'autoDescription' : 'fixedDescription')}
    >
      <RadioGroup
        aria-label={t('label')}
        value={value}
        onValueChange={(next: StreamSize) => onChange(next)}
        className='grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-2 pt-1'
      >
        {streamSizes.map(size => {
          const fixed = fixedStreamSize(size)
          return (
            <Radio.Root
              key={size}
              value={size}
              className={cn(
                controlSurfaceClassName,
                controlHoverClassName,
                chosenSurfaceClassName,
                'group flex min-w-0 cursor-pointer flex-col items-center gap-2 rounded-control px-1 py-2.5 text-xs text-foreground-muted transition-colors hover:text-foreground',
                focusRingClassName
              )}
            >
              <span
                aria-hidden
                className='grid h-8 place-items-center group-data-[checked]:text-primary'
              >
                {fixed ? <Shape {...fixed} /> : <IconArrowsMaximize className='size-6' />}
              </span>
              <span className='whitespace-nowrap tabular-nums'>
                {fixed ? t('pixels', { width: String(fixed.width), height: String(fixed.height) }) : t('auto')}
              </span>
            </Radio.Root>
          )
        })}
      </RadioGroup>
    </PanelSection>
  )
}
