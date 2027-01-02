import { cn } from '@/lib/utils'
import type { ViewerPlacement } from '@/shared/model/settings/viewer-placement'
import type { AccentColor } from '@/shared/model/theme/accent-color'
import type { AppTheme } from '@/shared/model/theme/app-themes'

type ThemeOption = AppTheme | 'system'

/**
 * A miniature page in one theme. The theme's class scopes its tokens, so the picture uses the real palette and the
 * chosen accent whatever theme the page itself is in. It names the default accent too, so that a theme of the page
 * with its own accent leaves the picture alone.
 */
const ThemeMiniature = ({
  theme,
  accentColor,
  withNavigation = true,
  className
}: {
  theme: AppTheme
  accentColor: AccentColor
  withNavigation?: boolean
  className?: string
}) => (
  <span
    className={cn(theme, 'flex h-full min-w-0 gap-1.5 bg-background p-2', className)}
    data-accent={accentColor}
  >
    {withNavigation ? <span className='w-[22%] rounded-[0.3125rem] bg-surface-navigation' /> : null}
    <span className='flex min-w-0 flex-1 flex-col gap-1.5'>
      <span className='h-1.5 w-[45%] rounded-full bg-control-border' />
      <span className='flex-1 rounded-[0.3125rem] bg-surface-editor' />
      <span className='h-1.5 w-[30%] rounded-full bg-primary' />
    </span>
  </span>
)

export const ThemePreview = ({ theme, accentColor }: { theme: ThemeOption; accentColor: AccentColor }) =>
  theme === 'system' ? (
    <span className='flex h-full'>
      <ThemeMiniature
        theme='light'
        accentColor={accentColor}
        withNavigation={false}
        className='flex-1'
      />
      <ThemeMiniature
        theme='dark'
        accentColor={accentColor}
        withNavigation={false}
        className='flex-1'
      />
    </span>
  ) : (
    <ThemeMiniature
      theme={theme}
      accentColor={accentColor}
    />
  )

const ViewerMiniature = () => (
  <span className='grid h-full min-h-0 place-items-center rounded-[0.375rem] bg-primary/15'>
    <span className='h-9 w-5 rounded-[0.3125rem] border-2 border-primary bg-background' />
  </span>
)

/** A miniature page in the current theme with the viewer where the placement puts it. */
export const ViewerLayoutPreview = ({ placement }: { placement: ViewerPlacement }) => (
  <span className='flex h-full gap-1.5 bg-background p-2'>
    <span className='w-[16%] rounded-[0.3125rem] bg-surface-navigation' />
    {placement === 'top' ? (
      <span className='flex min-w-0 flex-1 flex-col gap-1.5'>
        <span className='h-[46%]'>
          <ViewerMiniature />
        </span>
        <span className='h-1.5 w-[45%] rounded-full bg-control-border' />
        <span className='flex-1 rounded-[0.3125rem] bg-surface-editor' />
      </span>
    ) : (
      <>
        <span className='flex min-w-0 flex-1 flex-col gap-1.5'>
          <span className='h-1.5 w-[45%] rounded-full bg-control-border' />
          <span className='flex-1 rounded-[0.3125rem] bg-surface-editor' />
        </span>
        <span className='w-[30%]'>
          <ViewerMiniature />
        </span>
      </>
    )}
  </span>
)
