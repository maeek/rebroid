'use client'

import { useState, type CSSProperties, type ReactNode } from 'react'
import { DiffuseTransition } from '@/components/ui/diffuse-transition'
import { cn } from '@/lib/utils'
import { MachineEmblem } from './machine-emblem'
import { SignalField } from './signal-field'
import type { EmblemState } from './emblem-scene'
import type { HeldPicture } from './held-picture'
import type { SignalMood } from './signal-mood'

const emblemStates: Partial<Record<SignalMood, EmblemState>> = {
  asleep: 'asleep',
  adrift: 'asleep',
  lost: 'asleep',
  live: 'leaving'
}

/** Quiet words and buttons lie over a picture of any color here, not over a surface, so they stand out more. */
const stageTokens = {
  '--foreground-muted': '220 8% 84%',
  '--surface-band': '220 9% 25%',
  '--surface-band-hover': '220 9% 32%'
} as CSSProperties

/** The glyphs fade out around the letters, or small words would be hard to read among them. */
const wordsOnGlyphs =
  '[text-shadow:0_0_3px_#090a0c,0_0_6px_#090a0c,0_0_10px_#090a0c] [&_[data-slot=button]]:[text-shadow:none]'

/**
 * Covers a machine's screen while there is no live picture on it: the signal field, the machine's emblem where a
 * person waits for it, and the words with their actions. It always stands on dark, like the screen it covers. Once
 * the mood is `live` it lets every click and key through, clears and leaves.
 */
export const ScreenStage = ({
  mood,
  state,
  picture = null,
  emblem,
  onOpened,
  className,
  children
}: {
  mood: SignalMood
  /** What the words say. They diffuse into the next ones when it changes. */
  state: string
  /** The last picture of the screen, which the field softens and keeps moving, or with `live` its first one. */
  picture?: HeldPicture | null
  /** The machine's icon key, to show its emblem above the words. */
  emblem?: string | null
  /** The stage is gone and the screen has the whole box. */
  onOpened?: () => void
  className?: string
  children: ReactNode
}) => {
  const live = mood === 'live'
  const [opened, setOpened] = useState(live)
  if (!live && opened) setOpened(false)
  if (live && opened) return null

  return (
    <div
      data-slot='screen-stage'
      data-mood={mood}
      className={cn('dark pointer-events-none absolute inset-0 overflow-hidden text-foreground', className)}
      style={stageTokens}
    >
      <SignalField
        mood={mood}
        picture={picture}
        onOpened={() => {
          setOpened(true)
          onOpened?.()
        }}
      />
      <div className='absolute inset-0 flex overflow-y-auto'>
        <div className='m-auto flex w-full flex-col items-center'>
          {emblem ? (
            <MachineEmblem
              icon={emblem}
              state={emblemStates[mood] ?? 'awake'}
            />
          ) : null}
          <DiffuseTransition
            state={live ? null : state}
            layout='fill'
            className={cn('w-full', wordsOnGlyphs, !live && 'pointer-events-auto')}
          >
            {live ? null : children}
          </DiffuseTransition>
        </div>
      </div>
    </div>
  )
}
