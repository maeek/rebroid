'use client'

import { useEffect, useState } from 'react'
import { useFormatters } from '@/lib/use-formatters'

/**
 * Rendered after mount so the server and the first client paint agree; then ticks once a minute, so it shows whole
 * minutes only. Not the shared minute clock: that one is floored to wall-clock minutes, not to the container start.
 */
export const useUptime = (startedAt: string | null, running: boolean) => {
  const formatters = useFormatters()
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    if (!running || !startedAt) return
    const tick = () => setNow(Date.now())
    tick()
    const timer = setInterval(tick, 60_000)
    return () => clearInterval(timer)
  }, [running, startedAt])
  const started = startedAt ? Date.parse(startedAt) : Number.NaN
  return running && now !== null && !Number.isNaN(started) ? formatters.uptime(now - started, 'minutes') : null
}
