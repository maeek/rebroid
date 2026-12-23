'use client'

import { useEffect, useEffectEvent, type RefObject } from 'react'

export type StagePoint = { x: number; y: number }

/**
 * Follows a mouse or pen over the box a stage covers, as fractions of it, and reports null once it left. It listens on
 * the box itself, so a stage that lets clicks through to the screen under it still sees the pointer.
 */
export const useStagePointer = (within: RefObject<Element | null>, onMove: (at: StagePoint | null) => void) => {
  const report = useEffectEvent(onMove)
  useEffect(() => {
    const box = within.current?.closest('[data-slot=screen-stage]')?.parentElement
    if (!box) return
    const moved = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const { left, top, width, height } = box.getBoundingClientRect()
      if (width && height) report({ x: (event.clientX - left) / width, y: (event.clientY - top) / height })
    }
    const left = () => report(null)
    box.addEventListener('pointermove', moved)
    box.addEventListener('pointerleave', left)
    return () => {
      box.removeEventListener('pointermove', moved)
      box.removeEventListener('pointerleave', left)
    }
  }, [within])
}
