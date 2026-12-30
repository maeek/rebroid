'use client'

import type { ReactNode } from 'react'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { useDialogPayload } from '@/hooks/use-dialog-payload'

const footerStyle =
  'grid gap-1 border-t border-surface-border/50 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6'

/**
 * The details of an APK over the list, where they do not fit beside it: from the bottom on mobile, otherwise from the
 * right.
 */
export const ApkDetailsDrawer = <T,>({
  apk,
  onClose,
  title,
  summary,
  actions,
  children
}: {
  /** Null while nothing is open, or where the panel beside the list has the details. */
  apk: T | null
  onClose: () => void
  title: (apk: T) => string
  summary: (apk: T) => string
  actions?: (apk: T) => ReactNode
  children: (apk: T) => ReactNode
}) => {
  const desktop = useDesktopViewport()
  const { payload: shown, onOpenChangeComplete } = useDialogPayload(apk)
  const controls = {
    // Until the width is known there may still be room for the panel.
    open: apk !== null && desktop !== null,
    onOpenChange: (open: boolean) => {
      if (!open) onClose()
    },
    onOpenChangeComplete
  }
  const footer = shown === null ? null : actions?.(shown)

  if (!desktop) {
    return (
      <Drawer {...controls}>
        <DrawerContent className='max-h-[85svh]'>
          {shown === null ? null : (
            <>
              <div className='grid shrink-0 gap-1 px-5 pb-4 sm:px-6'>
                <DrawerTitle translate='no'>{title(shown)}</DrawerTitle>
                <DrawerDescription>{summary(shown)}</DrawerDescription>
              </div>
              <div className='scrollbar-thin grid min-h-0 content-start gap-6 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6'>
                {children(shown)}
              </div>
              {footer ? <div className={footerStyle}>{footer}</div> : null}
            </>
          )}
        </DrawerContent>
      </Drawer>
    )
  }

  return (
    <Sheet {...controls}>
      <SheetContent className='grid h-dvh w-full grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-lg'>
        {shown === null ? null : (
          <>
            <SheetHeader className='px-6 pt-5 pr-16 pb-4 text-left'>
              <SheetTitle
                translate='no'
                className='line-clamp-2 text-pretty'
              >
                {title(shown)}
              </SheetTitle>
              <SheetDescription>{summary(shown)}</SheetDescription>
            </SheetHeader>
            <div className='scrollbar-thin grid content-start gap-6 overflow-y-auto transform-gpu overscroll-contain px-6 pb-5'>
              {children(shown)}
            </div>
            {footer ? <div className={footerStyle}>{footer}</div> : null}
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
