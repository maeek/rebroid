'use client'

import { createContext, useContext, useState } from 'react'
import type { ComponentProps, ReactNode, Ref } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer'
import { EditorFormContext, EditorSectionContext } from '@/components/ui/editor-form-context'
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
 * shell's navigation. Use it for any modal that has no reason to differ from that rule. It stays what it opened as
 * until it has closed: changing over mounts the content again, and turning a tablet must not clear a form.
 */
export const ResponsiveDialog = ({ open, onOpenChange, onOpenChangeComplete, children }: ResponsiveDialogProps) => {
  // Unknown until hydrated: a phone must never flash the dialog, so the drawer is the safe default.
  const isDesktop = useDesktopViewport()
  const fitting: ResponsiveDialogMode = isDesktop === true ? 'dialog' : 'drawer'
  const [openedAs, setOpenedAs] = useState<ResponsiveDialogMode | null>(null)
  if (open && openedAs === null && isDesktop !== null) setOpenedAs(fitting)
  const mode = openedAs ?? fitting
  const completeOpenChange = (next: boolean) => {
    if (!next) setOpenedAs(null)
    onOpenChangeComplete?.(next)
  }
  const root =
    mode === 'dialog' ? (
      <Dialog
        open={open}
        onOpenChange={next => onOpenChange(next)}
        onOpenChangeComplete={completeOpenChange}
      >
        {children}
      </Dialog>
    ) : (
      <Drawer
        open={open}
        onOpenChange={next => onOpenChange(next)}
        onOpenChangeComplete={completeOpenChange}
      >
        {children}
      </Drawer>
    )

  return <ResponsiveDialogModeContext.Provider value={mode}>{root}</ResponsiveDialogModeContext.Provider>
}

export const ResponsiveDialogTrigger = (props: { asChild?: boolean; children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return mode === 'drawer' ? <DrawerTrigger {...props} /> : <DialogTrigger {...props} />
}

export const ResponsiveDialogContent = ({
  className,
  dialogClassName,
  drawerClassName,
  showCloseButton = true,
  ref,
  initialFocus,
  finalFocus,
  children,
  ...data
}: {
  className?: string
  /** Classes only the desktop dialog gets. */
  dialogClassName?: string
  /** Classes only the mobile drawer gets. */
  drawerClassName?: string
  /** The dialog's corner close button. Drawers close by swipe, backdrop or the content's own controls. */
  showCloseButton?: boolean
  ref?: Ref<HTMLDivElement>
  /** Where focus goes when the modal opens. */
  initialFocus?: ComponentProps<typeof DialogContent>['initialFocus']
  /** Where focus goes when the modal closes. */
  finalFocus?: ComponentProps<typeof DialogContent>['finalFocus']
  /** Lays the fields and sections out as in an editor. */
  'data-editor-dialog'?: string
  children: ReactNode
} & { [attribute: `data-${string}`]: string | undefined }) => {
  const mode = useResponsiveDialogMode()
  const inEditor = data['data-editor-dialog'] !== undefined
  if (mode === 'drawer')
    return (
      <DrawerContent
        {...data}
        ref={ref}
        className={cn(className, drawerClassName)}
        initialFocus={initialFocus}
        finalFocus={finalFocus}
      >
        <EditorFormContext.Provider value={inEditor}>
          <EditorSectionContext.Provider value={inEditor}>{children}</EditorSectionContext.Provider>
        </EditorFormContext.Provider>
      </DrawerContent>
    )
  return (
    <DialogContent
      {...data}
      ref={ref}
      showCloseButton={showCloseButton}
      initialFocus={initialFocus}
      finalFocus={finalFocus}
      className={cn(className, dialogClassName)}
    >
      {children}
    </DialogContent>
  )
}

/** The padding and scrolling a drawer lacks and the dialog has itself, for content that scrolls as a whole. */
export const ResponsiveDialogBody = ({ children }: { children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  if (mode === 'dialog') return children
  return (
    <div className='scrollbar-thin grid min-h-0 grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto overscroll-contain px-5 pb-5'>
      {children}
    </div>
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
