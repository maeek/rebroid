'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { IconUpload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { floatingLayerClassName, Surface } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

const isFileDrag = (event: DragEvent) => event.dataTransfer?.types.includes('Files') === true

export const ApkLibraryDropOverlay = ({
  disabled,
  onFiles
}: {
  disabled: boolean
  onFiles: (files: File[]) => void
}) => {
  const t = useTranslations('applications.apks.catalog.drop')
  const [dragging, setDragging] = useState(false)
  const dropFiles = useEffectEvent(onFiles)

  useEffect(() => {
    let depth = 0
    const reset = () => {
      depth = 0
      setDragging(false)
    }

    const enter = (event: DragEvent) => {
      if (!isFileDrag(event)) return
      event.preventDefault()
      if (disabled) return
      depth += 1
      setDragging(true)
    }
    const over = (event: DragEvent) => {
      if (event.defaultPrevented || !event.dataTransfer || !isFileDrag(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = disabled ? 'none' : 'copy'
    }
    const leave = (event: DragEvent) => {
      if (!isFileDrag(event)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    const drop = (event: DragEvent) => {
      if (!event.dataTransfer || !isFileDrag(event)) return
      event.preventDefault()
      reset()
      if (!disabled && event.dataTransfer.files.length) dropFiles(Array.from(event.dataTransfer.files))
    }

    if (disabled) reset()
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    window.addEventListener('dragend', reset)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      window.removeEventListener('dragend', reset)
      window.removeEventListener('blur', reset)
    }
  }, [disabled])

  if (!dragging || disabled) return null
  return createPortal(
    <div
      role='status'
      className={cn(
        'pointer-events-none fixed inset-0 grid place-items-center bg-background/70 p-6 text-center backdrop-blur-[2px] starting:opacity-0 transition-opacity duration-120 motion-reduce:transition-none',
        floatingLayerClassName
      )}
    >
      <div
        aria-hidden
        className='absolute inset-3 rounded-panel border-2 border-dashed border-primary/70 sm:inset-5'
      />
      <Surface
        level='floating'
        className='relative grid w-full max-w-sm justify-items-center gap-3 px-5 py-7 sm:px-8 sm:py-9'
      >
        <span className='grid size-14 place-items-center rounded-control border border-primary/20 bg-primary/10 text-primary'>
          <IconUpload
            aria-hidden
            className='size-7'
          />
        </span>
        <p className='text-lg font-medium'>{t('title')}</p>
        <p className='max-w-60 text-sm text-foreground-muted'>{t('description')}</p>
      </Surface>
    </div>,
    document.body
  )
}
