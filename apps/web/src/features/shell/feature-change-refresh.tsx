'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useTopicChange } from '@/shared/model/live/live-events-provider'

/** Longer than the web service answers from its last read of the features (`feature-manifest-cache.ts`). */
const refreshDelayMs = 2_000

/** Renders the page and its navigation again after a feature is turned on or off, here or anywhere else. */
export const FeatureChangeRefresh = () => {
  const router = useRouter()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useTopicChange('features', () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => router.refresh(), refreshDelayMs)
  })
  useEffect(() => () => clearTimeout(timer.current), [])

  return null
}
