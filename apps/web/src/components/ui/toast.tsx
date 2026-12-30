'use client'

import * as React from 'react'
import { Toast as ToastPrimitives } from '@base-ui/react/toast'
import { IconAlertTriangle, IconCheck, IconInfoCircle, IconX, type Icon } from '@tabler/icons-react'
import { cva, type VariantProps } from 'class-variance-authority'
import { useTranslations } from 'next-intl'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import styles from './toast.module.css'

const ToastProvider = ToastPrimitives.Provider

const ToastViewport = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Viewport>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Viewport>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Viewport
    ref={ref}
    className={cn(styles.viewport, className)}
    {...props}
  />
))
ToastViewport.displayName = 'ToastViewport'

// The surface stays opaque in every tone so the text reads the same over any page or device stream;
// only the icon chip carries the tone.
const Toast = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Root> & VariantProps<typeof toastIconVariants>
>(({ className, variant, swipeDirection = ['up', 'right'], ...props }, ref) => (
  <ToastPrimitives.Root
    ref={ref}
    data-tone={variant ?? 'neutral'}
    swipeDirection={swipeDirection}
    className={cn(
      styles.toast,
      'group pointer-events-auto rounded-panel border border-surface-border/60 bg-surface-elevated text-foreground shadow-floating',
      className
    )}
    {...props}
  />
))
Toast.displayName = 'Toast'

const ToastContent = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Content>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Content>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Content
    ref={ref}
    className={cn(styles.content, 'relative flex h-full items-start gap-3 overflow-hidden p-3 pr-11', className)}
    {...props}
  />
))
ToastContent.displayName = 'ToastContent'

const toastIconVariants = cva('flex size-7 shrink-0 items-center justify-center rounded-full', {
  variants: {
    variant: {
      neutral: 'bg-primary/16 text-primary',
      info: 'bg-info/16 text-info',
      success: 'bg-success/16 text-success',
      warning: 'bg-warning/18 text-warning',
      danger: 'bg-danger/16 text-danger'
    }
  },
  defaultVariants: {
    variant: 'neutral'
  }
})

const toastIcons: Record<NonNullable<VariantProps<typeof toastIconVariants>['variant']>, Icon> = {
  neutral: IconInfoCircle,
  info: IconInfoCircle,
  success: IconCheck,
  warning: IconAlertTriangle,
  danger: IconAlertTriangle
}

const ToastIcon = ({ variant }: VariantProps<typeof toastIconVariants>) => {
  const Glyph = toastIcons[variant ?? 'neutral']
  return (
    <span
      aria-hidden='true'
      className={toastIconVariants({ variant })}
    >
      <Glyph className='size-4' />
    </span>
  )
}

const ToastBody = ({ className, ...props }: React.ComponentProps<'div'>) => (
  <div
    className={cn('grid min-w-0 flex-1 gap-0.5 pt-0.5 [overflow-wrap:anywhere]', className)}
    {...props}
  />
)

const ToastClose = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Close>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Close>
>(({ className, ...props }, ref) => {
  const t = useTranslations('ui')
  return (
    <ToastPrimitives.Close
      ref={ref}
      aria-label={t('toast.close')}
      aria-hidden={false}
      className={cn(
        'touch-control absolute right-2 top-2 z-10 inline-flex size-8 items-center justify-center rounded-control text-foreground-muted transition-colors hover:bg-control-hover hover:text-foreground motion-reduce:transition-none',
        focusRingClassName,
        className
      )}
      {...props}
    >
      <IconX
        aria-hidden='true'
        className='size-4'
      />
    </ToastPrimitives.Close>
  )
})
ToastClose.displayName = 'ToastClose'

const toastActionClassName =
  'touch-control -mx-1.5 mt-1 inline-flex h-7 w-fit items-center rounded-control px-1.5 text-sm font-medium text-primary transition-colors hover:bg-primary/10 motion-reduce:transition-none'

const ToastAction = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Action>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Action>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Action
    ref={ref}
    className={cn(toastActionClassName, focusRingClassName, className)}
    {...props}
  />
))
ToastAction.displayName = 'ToastAction'

/** A second choice beside the toast's action, styled the same. */
const ToastSecondaryAction = ({ className, ...props }: React.ComponentProps<'button'>) => (
  <button
    type='button'
    className={cn(toastActionClassName, focusRingClassName, className)}
    {...props}
  />
)

const ToastActions = ({ className, ...props }: React.ComponentProps<'div'>) => (
  <div
    className={cn('flex flex-wrap gap-x-4', className)}
    {...props}
  />
)

const ToastTitle = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Title>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Title>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Title
    ref={ref}
    className={cn('text-sm leading-5 font-medium', className)}
    {...props}
  />
))
ToastTitle.displayName = 'ToastTitle'

const ToastDescription = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Description>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Description>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Description
    ref={ref}
    className={cn('text-sm leading-5 whitespace-pre-line text-foreground-muted', className)}
    {...props}
  />
))
ToastDescription.displayName = 'ToastDescription'

const ToastCount = ({ count }: { count: number }) => {
  const t = useTranslations('ui')
  return count > 0 ? (
    <span
      aria-hidden='true'
      className={cn(
        styles.count,
        'pointer-events-none absolute right-3 bottom-2 text-xs tabular-nums text-foreground-muted'
      )}
    >
      {t('toast.more', { count })}
    </span>
  ) : null
}

export {
  ToastProvider,
  ToastViewport,
  Toast,
  ToastContent,
  ToastIcon,
  ToastBody,
  ToastTitle,
  ToastDescription,
  ToastAction,
  ToastActions,
  ToastSecondaryAction,
  ToastClose,
  ToastCount
}
