'use client'

import { useEffect } from 'react'
import { timeZoneCookie } from './locales'

/** Reports the browser's time zone so later server renders format times in it, matching the client. */
export const TimeZoneCookie = () => {
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (!zone || document.cookie.split('; ').includes(`${timeZoneCookie}=${encodeURIComponent(zone)}`)) return
    document.cookie = `${timeZoneCookie}=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=lax`
  }, [])
  return null
}
