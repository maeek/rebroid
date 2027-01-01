'use client'

import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { useTopicChange } from '@/shared/model/live/live-events-provider'
import { forgetEverythingShown } from '@/shared/model/seen-pages'

/** Longer than the web service answers from its last read of the features (`feature-manifest-cache.ts`). */
const refreshDelayMs = 2_000

/**
 * Renders the page and its navigation again after a feature may have been turned on or off, here or anywhere else,
 * and drops what pages showed before once one was. The stream also says so each time it connects, such as after a
 * reload or when a phone wakes up. Nothing has changed then, and the lists keep what they show.
 */
export const FeatureChangeRefresh = () => {
  const router = useRouter()
  const client = useQueryClient()
  const { manifest } = useFeatureFlags()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const known = useRef<string>(undefined)
  // Undefined while the features cannot be read, which says nothing about them.
  const features = manifest?.features
    .filter(({ effective }) => effective)
    .map(({ key }) => key)
    .toSorted()
    .join()

  useTopicChange('features', () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => router.refresh(), refreshDelayMs)
  })
  useEffect(() => {
    if (features === undefined) return
    if (known.current !== undefined && known.current !== features) forgetEverythingShown(client)
    known.current = features
  }, [client, features])
  useEffect(() => () => clearTimeout(timer.current), [])

  return null
}
