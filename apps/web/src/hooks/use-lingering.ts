'use client'

import { useEffect, useState } from 'react'

/** Whether `value` is true, or was until less than `ms` ago. It bridges the gap between two states that follow. */
export const useLingering = (value: boolean, ms: number) => {
  const [lingering, setLingering] = useState(value)
  if (value && !lingering) setLingering(true)
  useEffect(() => {
    if (value || !lingering) return
    const timer = window.setTimeout(() => setLingering(false), ms)
    return () => window.clearTimeout(timer)
  }, [value, lingering, ms])
  return value || lingering
}
