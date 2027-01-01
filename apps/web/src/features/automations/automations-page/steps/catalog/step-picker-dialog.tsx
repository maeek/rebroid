'use client'

import { useId, type ReactNode, type RefObject } from 'react'
import {
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { StepPicker, type StepPickerProps } from './step-picker'

/** The step picker as the content of a responsive dialog. Its height stays the same while a search shortens the list. */
export function StepPickerDialogContent({
  title,
  description,
  footer,
  finalFocus,
  ...picker
}: Omit<StepPickerProps, 'layout' | 'searchId'> & {
  title: string
  description: string
  footer?: ReactNode
  finalFocus?: RefObject<HTMLElement | null>
}) {
  const isDrawer = useResponsiveDialogMode() === 'drawer'
  const searchId = useId()
  return (
    <ResponsiveDialogContent
      className='overflow-hidden'
      dialogClassName='flex h-[min(44rem,calc(100dvh-2rem))] max-w-full flex-col gap-0 p-0 sm:max-w-xl sm:p-0'
      drawerClassName='h-[94dvh] [&>:last-child]:flex-1'
      // On a phone the list is worth more at first than a keyboard over half of it.
      initialFocus={isDrawer ? undefined : () => document.getElementById(searchId)}
      finalFocus={finalFocus}
    >
      <ResponsiveDialogTitle className='shrink-0 px-4 pt-4 pr-12 pb-1 text-base font-medium [overflow-wrap:anywhere] max-lg:pt-0'>
        {title}
      </ResponsiveDialogTitle>
      <ResponsiveDialogDescription className='sr-only'>{description}</ResponsiveDialogDescription>
      <StepPicker
        {...picker}
        layout={isDrawer ? 'drawer' : 'popover'}
        searchId={searchId}
      />
      {footer ? <div className='shrink-0 border-t border-surface-border/60 p-2'>{footer}</div> : null}
    </ResponsiveDialogContent>
  )
}
