'use client'

import { useSyncExternalStore } from 'react'
import { appThemeNames, themeAccent } from '@/shared/model/theme/app-themes'
import { readDocumentAccentColorPreference } from '@/shared/model/theme/use-accent-color'
import { useFaviconOverride } from '@/shared/ui/document-identity'
import type { AccentColor } from '@/shared/model/theme/accent-color'

/** The name of the icon's colors: the theme in use when it has an accent of its own, or else the account's accent. */
const readIconAccent = () =>
  appThemeNames.find(theme => themeAccent(theme) && document.documentElement.classList.contains(theme)) ??
  readDocumentAccentColorPreference()

const subscribe = (onAccentChange: () => void) => {
  const observer = new MutationObserver(onAccentChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-accent'] })
  return () => observer.disconnect()
}

export const AccentFavicon = ({ initialAccentColor }: { initialAccentColor: AccentColor | null }) => {
  const accent = useSyncExternalStore(
    subscribe,
    () => (initialAccentColor === null ? null : readIconAccent()),
    () => initialAccentColor
  )
  const override = useFaviconOverride()

  if (override) {
    return (
      <link
        rel='icon'
        href={override}
      />
    )
  }

  return (
    <link
      rel='icon'
      type='image/svg+xml'
      sizes='any'
      href={accent === null ? '/rebroid-icon.svg' : `/favicon/${accent}`}
    />
  )
}
