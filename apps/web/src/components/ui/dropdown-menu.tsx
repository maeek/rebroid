'use client'

import * as React from 'react'
import { Menu as DropdownMenuPrimitive } from '@base-ui/react/menu'
import { IconCheck } from '@tabler/icons-react'
import { getBaseChildren, getBaseRender } from '@/components/ui/base-render'
import { handleMenuSelect, type MenuSelectEvent } from '@/components/ui/menu-select-event'
import { usePortalContainer } from '@/components/ui/portal-container'
import {
  actionMenuItemClassName,
  actionMenuSurfaceClassName,
  floatingLayerClassName,
  selectableActionMenuItemClassName,
  triggerResetClassName
} from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { popupFadeClassName } from './feedback-motion'

type WithAsChild = {
  asChild?: boolean
}

type WithInset = {
  inset?: boolean
}

type PositionerProps = {
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'right' | 'bottom' | 'left'
  sideOffset?: number
}

const DropdownMenu = DropdownMenuPrimitive.Root

const DropdownMenuTrigger = ({
  asChild,
  children,
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger> & WithAsChild) => {
  const view = getBaseRender(asChild, children)

  return (
    <DropdownMenuPrimitive.Trigger
      render={view}
      className={cn(!asChild && triggerResetClassName, className)}
      {...props}
    >
      {getBaseChildren(asChild, children)}
    </DropdownMenuPrimitive.Trigger>
  )
}

const DropdownMenuGroup = DropdownMenuPrimitive.Group

const DropdownMenuContent = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Popup>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Popup> & PositionerProps
>(({ className, sideOffset = 4, align = 'start', side, ...props }, ref) => (
  <DropdownMenuPrimitive.Portal container={usePortalContainer()}>
    <DropdownMenuPrimitive.Positioner
      align={align}
      className={floatingLayerClassName}
      side={side}
      sideOffset={sideOffset}
    >
      <DropdownMenuPrimitive.Popup
        ref={ref}
        className={cn('z-50 overflow-hidden', popupFadeClassName, actionMenuSurfaceClassName, className)}
        {...props}
      />
    </DropdownMenuPrimitive.Positioner>
  </DropdownMenuPrimitive.Portal>
))
DropdownMenuContent.displayName = 'DropdownMenuContent'

const DropdownMenuItem = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Item>,
  Omit<React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item>, 'onClick'> &
    WithInset &
    WithAsChild & {
      onClick?: React.MouseEventHandler<HTMLElement>
      onSelect?: (event: MenuSelectEvent) => void
      /** `danger` for what destroys something. */
      variant?: 'default' | 'danger'
    }
>(({ className, inset, asChild, children, onSelect, onClick, variant = 'default', ...props }, ref) => {
  const view = getBaseRender(asChild, children)

  return (
    <DropdownMenuPrimitive.Item
      ref={ref}
      render={view}
      data-variant={variant}
      className={cn(
        'relative flex cursor-default select-none items-center data-[variant=danger]:text-danger data-[variant=danger]:data-[highlighted]:bg-danger/10 data-[variant=danger]:data-[highlighted]:text-danger data-[variant=danger]:*:[svg]:!text-danger',
        selectableActionMenuItemClassName,
        {
          'pl-8': inset
        },
        className
      )}
      onClick={event => handleMenuSelect(event, onSelect, onClick)}
      {...props}
    >
      {getBaseChildren(asChild, children)}
    </DropdownMenuPrimitive.Item>
  )
})
DropdownMenuItem.displayName = 'DropdownMenuItem'

const DropdownMenuCheckboxItem = ({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>) => (
  <DropdownMenuPrimitive.CheckboxItem
    closeOnClick={false}
    className={cn('flex cursor-default items-center justify-between', actionMenuItemClassName, className)}
    {...props}
  >
    {children}
    <DropdownMenuPrimitive.CheckboxItemIndicator
      keepMounted
      className='shrink-0 text-primary data-[unchecked]:invisible'
    >
      <IconCheck className='size-4' />
    </DropdownMenuPrimitive.CheckboxItemIndicator>
  </DropdownMenuPrimitive.CheckboxItem>
)

const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup

const DropdownMenuRadioItem = ({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) => (
  <DropdownMenuPrimitive.RadioItem
    closeOnClick
    className={cn('flex cursor-default items-center', selectableActionMenuItemClassName, className)}
    {...props}
  >
    {children}
    <DropdownMenuPrimitive.RadioItemIndicator
      keepMounted
      className='ml-auto size-3.5 shrink-0 text-primary data-[unchecked]:invisible'
    >
      <IconCheck className='size-3.5' />
    </DropdownMenuPrimitive.RadioItemIndicator>
  </DropdownMenuPrimitive.RadioItem>
)

const DropdownMenuLabel = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.GroupLabel>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.GroupLabel> & WithInset
>(({ className, inset, ...props }, ref) => (
  <DropdownMenuPrimitive.GroupLabel
    ref={ref}
    className={cn(
      'px-2.5 py-1.5 text-xs/4 font-medium',
      {
        'pl-8': inset
      },
      className
    )}
    {...props}
  />
))
DropdownMenuLabel.displayName = 'DropdownMenuLabel'

const DropdownMenuSeparator = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <DropdownMenuPrimitive.Separator
    ref={ref}
    className={cn('my-0.5 h-px bg-surface-border/50', className)}
    {...props}
  />
))
DropdownMenuSeparator.displayName = 'DropdownMenuSeparator'

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuGroup
}
