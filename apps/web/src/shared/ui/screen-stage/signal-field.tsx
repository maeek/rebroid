'use client'

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { useMediaQuery } from '@/hooks/use-media-query'
import { SignalRenderer } from './signal-renderer'
import { useDrawing } from './use-drawing'
import { useStagePointer } from './use-stage-pointer'
import type { HeldPicture } from './held-picture'
import type { SignalMood } from './signal-mood'

/** The picture of a screen without a picture. A browser that cannot draw it gets a plain dark screen. */
export const SignalField = ({
  mood,
  picture,
  onOpened
}: {
  mood: SignalMood
  picture: HeldPicture | null
  /** The field opened all the way onto the live screen and can go. */
  onOpened: () => void
}) => {
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<SignalRenderer | null>(null)
  const still = useMediaQuery('(prefers-reduced-motion: reduce)', false)
  const [plain, setPlain] = useState(false)
  const opened = useEffectEvent(onOpened)
  const arrives = useEffectEvent(() => mood === 'live')

  // Layout effects, in this order: the first frame on screen already shows the held picture, never a gap before it.
  useLayoutEffect(() => {
    const element = canvas.current
    if (!element || plain) return
    const lost = () => setPlain(true)
    element.addEventListener('webglcontextlost', lost)
    try {
      renderer.current = new SignalRenderer(element, { still, onOpened: () => opened() })
    } catch {
      lost()
    }
    return () => {
      element.removeEventListener('webglcontextlost', lost)
      renderer.current?.dispose()
      renderer.current = null
    }
  }, [still, plain])
  useLayoutEffect(() => {
    renderer.current?.setPicture(picture, arrives())
    renderer.current?.resize()
  }, [picture, still, plain])
  useLayoutEffect(() => renderer.current?.setMood(mood), [mood, still, plain])

  useEffect(() => {
    if (plain && mood === 'live') opened()
  }, [plain, mood])

  useDrawing(canvas, renderer)
  useStagePointer(canvas, at => renderer.current?.pointAt(at))

  if (plain) return mood === 'live' ? null : <div className='absolute inset-0 bg-background' />
  return (
    <canvas
      ref={canvas}
      aria-hidden
      data-slot='signal-field'
      className='absolute inset-0 size-full'
    />
  )
}
