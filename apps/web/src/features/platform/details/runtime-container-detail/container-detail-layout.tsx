'use client'

import { useState, type ReactNode } from 'react'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { containerResourcePage, type ContainerResourceView } from '@/shared/model/container-resource-href'
import { PageActionBar, PageBarPlacesContext, PageBarSlot } from '@/shared/ui/page/page-action-bar'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ContainerResourceNavigation } from './container-resource-navigation'

/** Logs and the terminal fill the screen on desktop; the other tabs scroll with the page. */
const fillsViewport = (view: ContainerResourceView) => view === 'logs' || view === 'terminal'

export const ContainerDetailLayout = ({
  children,
  header,
  hostId,
  id,
  view,
  terminal
}: {
  children: ReactNode
  header: ReactNode
  hostId?: string
  /** The container's id; undefined while it loads. */
  id?: string
  view: ContainerResourceView
  /** Whether there is a terminal to show; undefined while that is not known. */
  terminal?: boolean
}) => {
  const isDesktop = useDesktopViewport()
  const [heading, setHeading] = useState<HTMLDivElement | null>(null)
  const [section, setSection] = useState<HTMLDivElement | null>(null)
  return (
    <PageBarPlacesContext value={isDesktop === false ? { heading, section } : null}>
      <StandardPage className={fillsViewport(view) ? 'gap-2 lg:h-(--console-content-height) lg:min-h-min' : 'gap-2'}>
        {header}
        <PageContent className={fillsViewport(view) ? 'lg:flex-1 lg:pb-6' : undefined}>
          <ContainerResourceNavigation
            hostId={hostId}
            id={id}
            view={view}
            terminal={terminal}
          />
          {children}
        </PageContent>
        <PageActionBar page={containerResourcePage(view)}>
          <PageBarSlot ref={setHeading} />
          <PageBarSlot ref={setSection} />
        </PageActionBar>
      </StandardPage>
    </PageBarPlacesContext>
  )
}
