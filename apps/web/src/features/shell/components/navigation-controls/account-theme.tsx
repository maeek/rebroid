import { appThemeOptions } from '@/components/ui/theme-toggle'
import { cn } from '@/lib/utils'
import { themeAccent } from '@/shared/model/theme/app-themes'

export const accountThemeOptions = [
  ...appThemeOptions.filter(option => option.value === 'system'),
  ...appThemeOptions.filter(option => option.value !== 'system')
]

/** The background of a theme, with its accent beside it where the theme brings one. */
export const AccountThemeSwatch = ({ theme }: { theme: (typeof appThemeOptions)[number]['value'] }) => (
  <span
    aria-hidden='true'
    className='flex h-3.5 w-5 shrink-0 overflow-hidden rounded-[calc(var(--shape-control)/3)] border border-foreground-muted/65'
  >
    {theme === 'system' ? (
      <>
        <span className='light flex-1 bg-background' />
        <span className='dark flex-1 bg-background' />
      </>
    ) : (
      <span className={cn('flex flex-1 bg-background', theme)}>
        {themeAccent(theme) ? <span className='ml-auto w-1.5 bg-primary' /> : null}
      </span>
    )}
  </span>
)
