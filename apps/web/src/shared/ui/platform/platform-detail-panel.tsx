'use client'

import type { ReactNode } from 'react'
import { usePhoneViewport } from '@/shared/ui/use-phone-viewport'
import { PlatformResourceSection } from './platform-resource-section'

/**
 * One titled panel of a Docker resource page. On phones the panels collapse to their title and a
 * short summary, so the most used ones can start open and the rest stay one tap away.
 */
export const PlatformDetailPanel = ({
  title,
  summary,
  actions,
  phoneOpen = true,
  children
}: {
  title: string
  /** Shown under the title while the panel is collapsed on a phone. */
  summary?: ReactNode
  actions?: ReactNode
  phoneOpen?: boolean
  children: ReactNode
}) => {
  const phone = usePhoneViewport()

  return (
    <PlatformResourceSection
      surface='plain'
      title={title}
      headingSpacing='compact'
      collapsible={phone}
      defaultOpen={phoneOpen}
      summary={phone ? summary : undefined}
      actions={phone ? undefined : actions}
      contentClassName='gap-4'
    >
      {phone && actions ? <div className='flex flex-wrap gap-2'>{actions}</div> : null}
      {children}
    </PlatformResourceSection>
  )
}
