'use client'

import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { cn } from '@/lib/utils'

/**
 * A toolbar button with a panel: a popover on desktop, a bottom drawer on mobile. The trigger and the title are
 * the same in both.
 */
export const ConsoleToolbarPanel = ({
  label,
  icon,
  open,
  onOpenChange,
  disabled,
  named = false,
  align = 'end',
  className,
  children
}: {
  label: string
  icon: ReactNode
  open: boolean
  onOpenChange: (open: boolean) => void
  disabled?: boolean
  /** Shows the label beside the icon. */
  named?: boolean
  align?: 'start' | 'center' | 'end'
  /** The popover's width. */
  className?: string
  children: ReactNode
}) => {
  const desktop = useDesktopViewport() === true
  const trigger = (
    <Button
      type='button'
      variant='ghost'
      size={named ? 'sm' : 'icon-sm'}
      aria-label={named ? undefined : label}
      disabled={disabled}
      onClick={desktop ? undefined : () => onOpenChange(!open)}
    >
      {icon}
      {named ? label : null}
    </Button>
  )

  if (!desktop) {
    return (
      <>
        {trigger}
        <Drawer
          open={open}
          onOpenChange={onOpenChange}
        >
          <DrawerContent>
            <div className='grid gap-3 overflow-y-auto px-4 pb-6'>
              <DrawerTitle>{label}</DrawerTitle>
              <DrawerDescription className='sr-only'>{label}</DrawerDescription>
              {children}
            </div>
          </DrawerContent>
        </Drawer>
      </>
    )
  }

  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}
    >
      <Tooltip disabled={named}>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align={align}
        className={cn('w-96 max-w-[calc(100vw-2rem)] p-4', className)}
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}
