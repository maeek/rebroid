'use client'

import { IconDeviceMobile, IconMoon, IconSun, IconSunMoon } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useTheme } from 'next-themes'
import { DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@/components/ui/dropdown-menu'
import { useThemeTransition } from '@/shared/model/theme/use-theme-transition'

/** `label` is the English name; screens show `ui.theme.<value>`. */
export const appThemeOptions = [
  { value: 'light', label: 'Light', Icon: IconSun },
  { value: 'dark', label: 'Dark', Icon: IconMoon },
  { value: 'oled', label: 'OLED', Icon: IconDeviceMobile },
  { value: 'system', label: 'System', Icon: IconSunMoon }
] as const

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
