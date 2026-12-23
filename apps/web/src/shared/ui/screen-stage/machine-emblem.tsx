'use client'

import { useEffect, useRef, useState } from 'react'
import { useMediaQuery } from '@/hooks/use-media-query'
import { cn } from '@/lib/utils'
import { MachineIconGlyph } from '@/shared/ui/machine-icon/machine-icon'
import { canDrawEmblem } from './drawing-power'
import { useDrawing } from './use-drawing'
import { useStagePointer } from './use-stage-pointer'
import type { EmblemScene, EmblemState } from './emblem-scene'

/**
 * A machine's logo while its screen is dark. It starts as the plain icon and becomes an object to turn and poke
 * once three.js has loaded, which happens only where an emblem shows and the browser draws fast enough for it. It is a toy: it says nothing the words beside it
 * do not say, so a keyboard and a screen reader skip it.
 */
export const MachineEmblem = ({ icon, state }: { icon: string; state: EmblemState }) => {
  const place = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<EmblemScene | null>(null)
  const still = useMediaQuery('(prefers-reduced-motion: reduce)', false)
  const [built, setBuilt] = useState(false)

  useEffect(() => {
    // Asked for here, so a browser without WebGL never downloads three.js.
    const context = canvas.current?.getContext('webgl2', {
      alpha: true,
      antialias: true,
      powerPreference: 'low-power'
    })
    if (still || !context) return
    let current = true
    const build = async () => {
      if (!(await canDrawEmblem()) || !current) return
      const { EmblemScene: Scene } = await import('./emblem-scene')
      if (!current || !canvas.current || !place.current) return
      const emblem = await Scene.open(canvas.current, context, place.current, icon)
      if (!current) {
        emblem.dispose()
        return
      }
      scene.current = emblem
      setBuilt(true)
    }
    build()
      // Without the chunk the plain icon stays.
      .catch(() => undefined)
    return () => {
      current = false
      scene.current?.dispose()
      scene.current = null
      setBuilt(false)
    }
  }, [icon, still])
  useEffect(() => {
    if (built) scene.current?.setState(state)
  }, [built, state])

  useDrawing(canvas, scene)
  useStagePointer(place, at => scene.current?.lookAt(at ? { x: at.x * 2 - 1, y: at.y * 2 - 1 } : null))

  return (
    <div
      ref={place}
      aria-hidden
      data-slot='machine-emblem'
      className={cn(
        'pointer-events-auto relative size-28 shrink-0 touch-pan-y select-none motion-safe:transition-opacity motion-safe:duration-300 motion-safe:starting:opacity-0',
        built && 'cursor-grab active:cursor-grabbing'
      )}
      onPointerEnter={event => {
        if (event.pointerType !== 'touch') scene.current?.attend(true)
      }}
      onPointerLeave={() => scene.current?.attend(false)}
      onPointerDown={event => {
        if (event.button !== 0 || !scene.current) return
        event.currentTarget.setPointerCapture(event.pointerId)
        scene.current.grab(event.clientX, event.clientY)
      }}
      onPointerMove={event => scene.current?.pull(event.clientX, event.clientY)}
      onPointerUp={() => scene.current?.drop()}
      onPointerCancel={() => scene.current?.drop()}
    >
      <MachineIconGlyph
        icon={icon}
        stroke={1.25}
        className={cn(
          'absolute inset-0 m-auto size-20 motion-safe:transition-[opacity,filter,color] motion-safe:duration-300',
          state === 'asleep' ? 'text-foreground-subtle' : 'text-primary',
          (built || state === 'leaving') && 'opacity-0 blur-xs'
        )}
      />
      {still ? null : (
        <canvas
          ref={canvas}
          className={cn(
            'pointer-events-none absolute -inset-[75%] size-[250%] motion-safe:transition-opacity motion-safe:duration-300',
            (!built || state === 'leaving') && 'opacity-0'
          )}
        />
      )}
    </div>
  )
}
