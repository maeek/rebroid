'use client'

import type { ReactNode } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { IconChevronLeft, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { cn } from '@/lib/utils'

/** A titled part of a panel. */
export const PanelSection = ({
  title,
  description,
  children
}: {
  title: string
  description?: string
  children: ReactNode
}) => (
  <section
    aria-label={title}
    className='grid min-w-0 gap-2'
  >
    <h3 className='text-sm font-medium'>{title}</h3>
    {description ? <p className='-mt-1 text-xs text-foreground-muted'>{description}</p> : null}
    {children}
  </section>
)

/**
 * The settings and tools of a screen. On desktop it slides in over the right edge of the screen, which stays in use
 * beside it, so a person sees what a choice does. On phones it comes from the bottom.
 */
export const ConsolePanel = ({
  title,
  open,
  host,
  onOpenChange,
  onBack,
  children
}: {
  title: string
  open: boolean
  /** The element around the screen, which the panel stays in on desktop. */
  host: HTMLElement | null
  onOpenChange: (open: boolean) => void
  /** Leads back to the menu it was opened from. */
  onBack?: () => void
  children: ReactNode
}) => {
  const t = useTranslations('virtualMachines.console.toolbar')
  const desktop = useDesktopViewport() === true

  if (!desktop)
    return (
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
      >
        <DrawerContent className='max-h-[85svh]'>
          <div className='flex min-h-11 shrink-0 items-center gap-1 px-4'>
            {onBack ? (
              <Button
                type='button'
                variant='ghost'
                size='icon-md'
                className='-ms-3 size-11'
                aria-label={t('backToTools')}
                onClick={onBack}
              >
                <IconChevronLeft aria-hidden />
              </Button>
            ) : null}
            <DrawerTitle className='min-w-0 flex-1'>{title}</DrawerTitle>
            <DrawerDescription className='sr-only'>{title}</DrawerDescription>
          </div>
          <div className='min-h-0 overflow-y-auto overscroll-contain px-4 pt-2 pb-[calc(1.5rem+env(safe-area-inset-bottom))]'>
            {children}
          </div>
        </DrawerContent>
      </Drawer>
    )

  return (
    <Dialog.Root
      open={open && host !== null}
      onOpenChange={onOpenChange}
      modal={false}
      disablePointerDismissal
    >
      <Dialog.Portal container={host}>
        <Dialog.Popup
          data-slot='console-panel'
          className={cn(
            'absolute inset-y-0 right-0 z-20 flex w-90 max-w-full flex-col border-l border-surface-border bg-surface-dialog shadow-floating outline-none',
            'transition-transform duration-200 ease-out data-[ending-style]:translate-x-full data-[starting-style]:translate-x-full motion-reduce:transition-none'
          )}
        >
          <div className='flex min-h-11 shrink-0 items-center justify-between gap-2 ps-4 pe-2'>
            <Dialog.Title className='min-w-0 truncate text-base font-medium'>{title}</Dialog.Title>
            <Dialog.Close
              render={
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-sm'
                  aria-label={t('closePanel')}
                />
              }
            >
              <IconX aria-hidden />
            </Dialog.Close>
          </div>
          <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-thin px-4 pt-1 pb-4'>
            {children}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
