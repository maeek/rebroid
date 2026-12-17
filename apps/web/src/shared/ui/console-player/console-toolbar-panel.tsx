'use client'

import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'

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
  children
}: {
  label: string
  icon: ReactNode
  open: boolean
  onOpenChange: (open: boolean) => void
  disabled?: boolean
  children: ReactNode
}) => {
  const desktop = useDesktopViewport() === true
  const trigger = (
    <Button
      type='button'
      variant='ghost'
      size='icon-sm'
      aria-label={label}
      disabled={disabled}
      onClick={desktop ? undefined : () => onOpenChange(!open)}
    >
      {icon}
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
            <div className='grid gap-3 px-4 pb-6'>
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
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align='end'
        className='w-96 max-w-[calc(100vw-2rem)] p-4'
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}
