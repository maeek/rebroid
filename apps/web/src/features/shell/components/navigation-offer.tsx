import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { IconX } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { NavigationHint } from './navigation-hint'
import { variantStyles, type NavigationVariant } from './protected-navigation-config'
import type { NavigationIcon } from '@/shared/navigation/area'

type ControlProps = Pick<ComponentProps<'button'>, 'className' | 'aria-label'> & { children: ReactNode }

/**
 * A quiet row above the account that offers one thing and can be dismissed. The collapsed rail has only its icon.
 * `control` draws the button or link that takes the offer.
 */
export const NavigationOffer = ({
  slot,
  variant,
  label,
  Icon,
  dismissLabel,
  onDismiss,
  control,
  className
}: {
  slot: string
  variant: NavigationVariant
  label: string
  Icon: NavigationIcon
  dismissLabel: string
  onDismiss: () => void
  control: (props: ControlProps) => ReactElement
  className?: string
}) => {
  if (variant === 'rail') {
    return (
      <NavigationHint label={label}>
        {control({
          'aria-label': label,
          className: cn(variantStyles.rail.item, 'text-foreground-muted hover:text-foreground', className),
          children: (
            <Icon
              aria-hidden='true'
              className={variantStyles.rail.icon}
            />
          )
        })}
      </NavigationHint>
    )
  }

  const styles = variantStyles[variant]
  return (
    <div
      data-slot={slot}
      className={cn('flex min-w-0 items-center gap-1', className)}
    >
      {control({
        className: cn(styles.item, focusRingClassName, 'min-w-0 flex-1 text-left text-foreground-muted'),
        children: (
          <>
            <span className={styles.iconWrap}>
              <Icon
                aria-hidden='true'
                className={styles.icon}
              />
            </span>
            <span className={cn(styles.label, 'truncate')}>{label}</span>
          </>
        )
      })}
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        className={cn('text-foreground-muted', variant === 'drawer' && 'size-11')}
        aria-label={dismissLabel}
        onClick={onDismiss}
      >
        <IconX aria-hidden='true' />
      </Button>
    </div>
  )
}
