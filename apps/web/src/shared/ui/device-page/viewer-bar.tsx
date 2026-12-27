'use client'

import { useMemo, useState, type ReactNode } from 'react'
import type { ViewerTopBarPlaces } from './viewer-top-bar'

/** The places a screen fills in a `ViewerBar`, for `ViewerTopBar`, and what puts them there. */
export const useViewerBarPlaces = () => {
  const [title, setTitle] = useState<HTMLElement | null>(null)
  const [tools, setTools] = useState<HTMLElement | null>(null)
  // Docked screens register again with new places.
  const places = useMemo<ViewerTopBarPlaces>(() => ({ title, tools }), [title, tools])
  return { places, setTitle, setTools }
}

/**
 * The bar over a screen that has the page to itself, on a phone and in a viewer's own window: the way back, the name of
 * the machine and the controls of its screen.
 */
export const ViewerBar = ({
  back,
  name,
  setTitle,
  setTools
}: {
  back: ReactNode
  name: ReactNode
} & Omit<ReturnType<typeof useViewerBarPlaces>, 'places'>) => (
  <>
    <div className='flex min-w-0 flex-1 items-center gap-0.5 lg:max-w-[30%] lg:flex-none'>
      {back}
      <div className='relative flex min-h-11 min-w-0 flex-col justify-center'>
        <h1 className='truncate text-sm/5 font-medium'>{name}</h1>
        <div
          ref={setTitle}
          className='flex min-w-0 empty:hidden'
        />
      </div>
    </div>
    <div
      ref={setTools}
      className='flex max-w-[65%] min-w-0 shrink-0 items-center justify-end lg:max-w-none lg:flex-1 lg:shrink'
    />
  </>
)
