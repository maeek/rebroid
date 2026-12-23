'use client'

import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { IconBrandDocker } from '@tabler/icons-react'
import { useMediaQuery } from '@/hooks/use-media-query'
import { cn } from '@/lib/utils'
import { useMarkSubject } from '@/shared/ui/document-identity'
import { MachineIconGlyph } from '@/shared/ui/machine-icon/machine-icon'
import { atHome, markHome, markHomeMs, markScene, markSceneMs, type MarkActor } from './mark-scene'
import { isMarkTile, markTiles, type MarkSubject } from './mark-subject'
import { MarkWash } from './rebroid-icon'
import styles from './rebroid-icon.module.css'

/** The next page may be about the same kind of machine. The mark waits this long before it turns back. */
const patienceMs = 200

/**
 * The Rebroid mark of the navigation. On the page of a machine its cursor clicks the tile of that machine's system,
 * which takes over the mark, together with the icon and the name of the tab. Elsewhere it is the whole mark.
 */
export const LivingMark = () => {
  const wash = useId()
  const subject = useMarkSubject()
  const still = useMediaQuery('(prefers-reduced-motion: reduce)', false)
  const root = useRef<HTMLSpanElement>(null)
  /**
   * The machine on stage. It has to leave before the next one comes, also when the next one is the same again. A new
   * entrance is a new object.
   */
  const [stage, setStage] = useState<{ entrance: { machine: MarkSubject }; leaving: boolean } | null>(null)
  if (stage === null && subject !== null) setStage({ entrance: { machine: subject }, leaving: false })
  const entrance = stage?.entrance ?? null
  const leaving = stage?.leaving ?? false
  const shown = entrance?.machine ?? null

  /** Moves every part on, over what moved it before. */
  const play = useEffectEvent((framesOf: (element: HTMLElement, name: MarkActor) => Keyframe[], duration: number) => {
    // A browser without the Web Animations API keeps the whole mark.
    const parts = [...(root.current?.querySelectorAll<HTMLElement>('[data-actor]') ?? [])].filter(
      element => typeof element.animate === 'function'
    )
    const scene = parts.map(element => [element, framesOf(element, element.dataset.actor as MarkActor)] as const)
    return scene.map(([element, frames]) => element.animate(frames, { duration: still ? 0 : duration, fill: 'both' }))
  })

  useEffect(() => {
    if (!entrance) return
    const scene = markScene(entrance.machine)
    const animations = play((_element, name) => scene[name] ?? [], markSceneMs)
    return () => animations.forEach(animation => animation.cancel())
  }, [entrance])

  const away = shown !== null && subject !== shown
  useEffect(() => {
    if (!away) return
    const timer = setTimeout(() => setStage(current => current && { ...current, leaving: true }), patienceMs)
    return () => clearTimeout(timer)
  }, [away, entrance])

  useEffect(() => {
    if (!leaving) return
    const animations = play((element, name) => markHome(name, getComputedStyle(element)), markHomeMs)
    if (animations.length) animations[0].onfinish = () => setStage(null)
    return () => animations.forEach(animation => animation.cancel())
  }, [leaving, entrance])

  // Each part is an element of its own, so the browser can move it without the page, which is busy opening.
  const actor = (name: MarkActor) => (
    <span
      key={name}
      data-actor={name}
      className={cn(
        'absolute top-0 left-0 size-[200%] origin-top-left',
        shown && 'will-change-transform',
        name === shown && 'z-1'
      )}
      style={{ transform: atHome }}
    >
      <svg
        viewBox='0 0 16 16'
        className='size-full overflow-visible'
      >
        <MarkWash id={`${wash}-${name}`} />
        <use
          href={`/rebroid-mark.svg#${name}`}
          fill={`url(#${wash}-${name})`}
          stroke={`url(#${wash}-${name})`}
          color='var(--mark-cursor)'
        />
      </svg>
    </span>
  )

  return (
    <span
      ref={root}
      aria-hidden
      data-slot='living-mark'
      data-subject={shown ?? undefined}
      className={cn(styles.icon, 'relative inline-flex size-6 shrink-0 text-primary')}
    >
      {markTiles.map(actor)}
      {actor('cursor')}
      {shown && !isMarkTile(shown) ? (
        <span
          data-actor='glyph'
          className='absolute inset-0 flex items-center justify-center opacity-0'
        >
          {shown === 'docker' ? (
            <IconBrandDocker className='size-6' />
          ) : (
            <MachineIconGlyph
              icon={shown}
              className='size-5.5'
            />
          )}
        </span>
      ) : null}
    </span>
  )
}
