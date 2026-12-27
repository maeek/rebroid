'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { PageBackLink } from '@/shared/ui/page/page-breadcrumbs'
import { useViewerBarPlaces, ViewerBar } from './viewer-bar'
import { ViewerTopBar } from './viewer-top-bar'
import type { Route } from 'next'

/**
 * The window of a screen alone, outside the shell: one bar with the way back to the machine, its name and the controls,
 * and the screen edge to edge below it.
 */
export const ViewerWindow = ({
  name,
  backHref,
  children
}: {
  name: ReactNode
  /** The machine's page. */
  backHref: Route
  children: ReactNode
}) => {
  const t = useTranslations('sharedUi.viewerWindow')
  const { places, ...bar } = useViewerBarPlaces()
  return (
    <main className='flex h-dvh flex-col overflow-hidden bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'>
      <header className='flex min-h-12 shrink-0 items-center gap-2 border-b border-border/60 px-[max(--spacing(4),env(safe-area-inset-left))] lg:px-3'>
        <ViewerBar
          {...bar}
          name={name}
          back={
            <PageBackLink
              href={backHref}
              label={t('back')}
            />
          }
        />
      </header>
      <ViewerTopBar value={places}>
        <div className='min-h-0 flex-1'>{children}</div>
      </ViewerTopBar>
    </main>
  )
}
