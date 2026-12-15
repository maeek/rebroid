'use client'

import { createContext, useContext } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { cn } from '@/lib/utils'

type ResponsiveDialogMode = 'dialog' | 'drawer'

const ResponsiveDialogModeContext = createContext<ResponsiveDialogMode>('dialog')

/** Whether the surrounding responsive dialog shows as a centred dialog (desktop) or a bottom drawer (mobile). */
export const useResponsiveDialogMode = () => useContext(ResponsiveDialogModeContext)

type ResponsiveDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenChangeComplete?: (open: boolean) => void
  children: ReactNode
}

/**
 * A modal that is a dialog on desktop and a bottom drawer on mobile, split at the same `lg` breakpoint as the
 * shell's navigation. Use it for any modal that has no reason to differ from that rule.
 */
export const ResponsiveDialog = ({ open, onOpenChange, onOpenChangeComplete, children }: ResponsiveDialogProps) => {
  // Unknown until hydrated: a phone must never flash the dialog, so the drawer is the safe default.
  const mode: ResponsiveDialogMode = useDesktopViewport() === true ? 'dialog' : 'drawer'
  const root =
    mode === 'dialog' ? (
      <Dialog
        open={open}
        onOpenChange={next => onOpenChange(next)}
        onOpenChangeComplete={onOpenChangeComplete}
      >
        {children}
      </Dialog>
    ) : (
      <Drawer
        open={open}
        onOpenChange={next => onOpenChange(next)}
        onOpenChangeComplete={onOpenChangeComplete}
      >
        {children}
      </Drawer>
    )

  return <ResponsiveDialogModeContext.Provider value={mode}>{root}</ResponsiveDialogModeContext.Provider>
}

export const ResponsiveDialogContent = ({
  className,
  dialogClassName,
  drawerClassName,
  showCloseButton = true,
  finalFocus,
  children
}: {
  className?: string
  /** Classes only the desktop dialog gets. */
  dialogClassName?: string
  /** Classes only the mobile drawer gets. */
  drawerClassName?: string
  /** The dialog's corner close button. Drawers close by swipe, backdrop or the content's own controls. */
  showCloseButton?: boolean
  /** Where focus goes when the modal closes. */
  finalFocus?: ComponentProps<typeof DialogContent>['finalFocus']
  children: ReactNode
}) => {
  const mode = useResponsiveDialogMode()
  if (mode === 'drawer')
    return (
      <DrawerContent
        className={cn(className, drawerClassName)}
        finalFocus={finalFocus}
      >
        {children}
      </DrawerContent>
    )
  return (
    <DialogContent
      showCloseButton={showCloseButton}
      finalFocus={finalFocus}
      className={cn(className, dialogClassName)}
    >
      {children}
    </DialogContent>
  )
}

export const ResponsiveDialogTitle = (props: ComponentProps<typeof DialogTitle>) => {
  const mode = useResponsiveDialogMode()
  return mode === 'drawer' ? <DrawerTitle {...props} /> : <DialogTitle {...props} />
}

export const ResponsiveDialogDescription = (props: ComponentProps<typeof DialogDescription>) => {
  const mode = useResponsiveDialogMode()
  return mode === 'drawer' ? <DrawerDescription {...props} /> : <DialogDescription {...props} />
}
