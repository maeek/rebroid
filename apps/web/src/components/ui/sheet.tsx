'use client'

import * as React from 'react'
import { Dialog as SheetPrimitive } from '@base-ui/react/dialog'
import { IconX } from '@tabler/icons-react'
import { cva, type VariantProps } from 'class-variance-authority'
import { useTranslations } from 'next-intl'
import { dialogSurfaceClassName, overlayClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { useModalBack } from './use-modal-back'

const Sheet = <Payload,>(props: SheetPrimitive.Root.Props<Payload>) => {
  const controls = useModalBack<SheetPrimitive.Root.ChangeEventDetails>(props)
  return (
    <SheetPrimitive.Root
      {...props}
      {...controls}
    />
  )
}
const SheetTrigger = SheetPrimitive.Trigger

const SheetPortal = SheetPrimitive.Portal

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Backdrop>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Backdrop>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Backdrop
    ref={ref}
    data-slot='sheet-overlay'
    className={cn(
      'fixed inset-0 z-50 opacity-100 transition-opacity duration-200 ease-out data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 motion-reduce:transition-none',
      overlayClassName,
      className
    )}
    {...props}
  />
))
SheetOverlay.displayName = 'SheetOverlay'

const sheetVariants = cva(
  'scrollbar-thin fixed z-50 gap-4 overflow-x-hidden p-6 shadow-floating transition-transform duration-200 ease-out motion-reduce:transition-none',
  {
    variants: {
      side: {
        top: 'inset-x-0 top-0 border-b data-[starting-style]:-translate-y-full data-[ending-style]:-translate-y-full',
        bottom:
          'inset-x-0 bottom-0 border-t data-[starting-style]:translate-y-full data-[ending-style]:translate-y-full',
        left: 'inset-y-0 left-0 h-full w-3/4 border-r data-[starting-style]:-translate-x-full data-[ending-style]:-translate-x-full sm:max-w-sm',
        right:
          'inset-y-0 right-0 h-full w-3/4 border-l data-[starting-style]:translate-x-full data-[ending-style]:translate-x-full sm:max-w-sm'
      }
    },
    defaultVariants: {
      side: 'right'
    }
  }
)

interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof SheetPrimitive.Popup>, VariantProps<typeof sheetVariants> {}

const SheetContent = React.forwardRef<React.ElementRef<typeof SheetPrimitive.Popup>, SheetContentProps>(
  ({ side = 'right', className, children, ...props }, ref) => {
    const t = useTranslations('ui')
    return (
      <SheetPortal>
        <SheetOverlay />
        <SheetPrimitive.Popup
          ref={ref}
          className={cn(sheetVariants({ side }), dialogSurfaceClassName, 'rounded-none! border-0!', className)}
          {...props}
        >
          <SheetPrimitive.Close className='touch-control absolute right-4 top-4 inline-flex items-center justify-center rounded-full opacity-70 ring-offset-background transition-[background-color,opacity] hover:bg-surface-band/80 hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[open]:bg-surface-band'>
            <IconX
              aria-hidden
              className='size-4'
            />
            <span className='sr-only'>{t('dialog.close')}</span>
          </SheetPrimitive.Close>
          {children}
        </SheetPrimitive.Popup>
      </SheetPortal>
    )
  }
)
SheetContent.displayName = 'SheetContent'

const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn('flex flex-col space-y-2 text-center sm:text-left', className)}
    {...props}
  />
)
SheetHeader.displayName = 'SheetHeader'

const SheetTitle = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title
    ref={ref}
    className={cn('text-lg font-medium wrap-anywhere text-foreground', className)}
    {...props}
  />
))
SheetTitle.displayName = 'SheetTitle'

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description
    ref={ref}
    className={cn('text-sm text-foreground-muted', className)}
    {...props}
  />
))
SheetDescription.displayName = 'SheetDescription'

export { Sheet, SheetTrigger, SheetContent, SheetHeader, SheetTitle, SheetDescription }
