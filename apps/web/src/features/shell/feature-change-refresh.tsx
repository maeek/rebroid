'use client'

import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTopicChange } from '@/shared/model/live/live-events-provider'
import { forgetEverythingShown } from '@/shared/model/seen-pages'

/** Longer than the web service answers from its last read of the features (`feature-manifest-cache.ts`). */
const refreshDelayMs = 2_000

/** Renders the page and its navigation again, without what pages showed before, after a feature is turned on or off, here or anywhere else. */
export const FeatureChangeRefresh = () => {
  const router = useRouter()
  const client = useQueryClient()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useTopicChange('features', () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      forgetEverythingShown(client)
      router.refresh()
    }, refreshDelayMs)
  })
  useEffect(() => () => clearTimeout(timer.current), [])

  return null
}
