'use client'

import { IconDeviceMobile, IconMoon, IconPalette, IconSun, IconSunMoon } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useTheme } from 'next-themes'
import { DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@/components/ui/dropdown-menu'
import { useThemeTransition } from '@/shared/model/theme/use-theme-transition'
import type { AppTheme } from '@/shared/model/theme/app-themes'

/** Screens show the label for each value from `ui.theme.<value>`. */
export const appThemeOptions = [
  { value: 'light', Icon: IconSun },
  { value: 'dark', Icon: IconMoon },
  { value: 'oled', Icon: IconDeviceMobile },
  { value: 'system', Icon: IconSunMoon },
  { value: 'night-owl', Icon: IconPalette },
  { value: 'light-owl', Icon: IconPalette },
  { value: 'catppuccin-mocha', Icon: IconPalette },
  { value: 'tokyo-night', Icon: IconPalette },
  { value: 'nord', Icon: IconPalette },
  { value: 'everforest', Icon: IconPalette }
] as const satisfies readonly { value: AppTheme | 'system'; Icon: typeof IconSun }[]

export const ThemeMenuItems = () => {
  const t = useTranslations('ui.theme')
  const { theme } = useTheme()
  const setTheme = useThemeTransition()
  return (
    <DropdownMenuRadioGroup
      value={theme}
      onValueChange={value => {
        const option = appThemeOptions.find(item => item.value === value)
        if (option) setTheme(option.value)
      }}
    >
      {appThemeOptions.map(({ value, Icon }) => (
        <DropdownMenuRadioItem
          key={value}
          value={value}
        >
          <Icon className='size-3.5' /> {t(value)}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )
}
