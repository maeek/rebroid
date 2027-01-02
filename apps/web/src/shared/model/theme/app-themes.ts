type AppThemeTraits = {
  scheme: 'light' | 'dark'
  /** The accent that the theme sets in globals.css, for a theme that does not take the one of the account. */
  accent?: string
}

/** The themes a person can choose beside System. The name is also the class that holds the theme's tokens. */
export const appThemes = {
  light: { scheme: 'light' },
  dark: { scheme: 'dark' },
  oled: { scheme: 'dark' },
  'night-owl': { scheme: 'dark', accent: '221 100% 75.5%' },
  'light-owl': { scheme: 'light', accent: '174 59% 28.6%' },
  'catppuccin-mocha': { scheme: 'dark', accent: '267 84% 81%' },
  'tokyo-night': { scheme: 'dark', accent: '221 89% 72.4%' },
  nord: { scheme: 'dark', accent: '193 43% 67.5%' },
  everforest: { scheme: 'dark', accent: '83 34% 62.7%' }
} as const satisfies Record<string, AppThemeTraits>

export type AppTheme = keyof typeof appThemes

export const appThemeNames = Object.keys(appThemes) as AppTheme[]

const traitsOf = (theme: string | undefined): AppThemeTraits | undefined =>
  theme !== undefined && Object.hasOwn(appThemes, theme) ? appThemes[theme as AppTheme] : undefined

/** Takes the resolved theme. One that is not known yet counts as dark, like the default theme. */
export const isDarkTheme = (resolvedTheme: string | undefined) => traitsOf(resolvedTheme)?.scheme !== 'light'

/** The accent a theme brings along, or undefined where the account's own accent counts. */
export const themeAccent = (theme: string | undefined) => traitsOf(theme)?.accent
