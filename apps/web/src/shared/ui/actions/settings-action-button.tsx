import type { ComponentProps } from 'react'
import { IconSettings, type Icon } from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import { PageHeaderActionButton } from './page-header-action-button'

type SettingsActionButtonProps = Omit<
  ComponentProps<typeof PageHeaderActionButton>,
  'icon' | 'phoneIcon' | 'size' | 'variant'
> & {
  desktopIcon: Icon
  size?: 'sm' | 'md'
}

/** A settings header action that shows a settings icon on phones. */
export function SettingsActionButton({
  label,
  desktopIcon,
  size = 'sm',
  className,
  ...props
}: SettingsActionButtonProps) {
  return (
    <PageHeaderActionButton
      type='button'
      variant='secondary'
      size={size}
      icon={desktopIcon}
      phoneIcon={IconSettings}
      label={label}
      className={cn(
        "max-sm:min-h-(--page-header-control-visual-size) max-sm:min-w-(--page-header-control-visual-size) relative touch:after:absolute touch:after:-inset-1 touch:after:content-['']",
        className
      )}
      aria-label={label}
      title={label}
      {...props}
    />
  )
}
