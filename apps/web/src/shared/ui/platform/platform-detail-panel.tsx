'use client'

import type { ReactNode } from 'react'
import { usePhoneViewport } from '@/hooks/use-phone-viewport'
import { DetailFields, loadingDetailFields } from '@/shared/ui/detail-fields'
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

/** Loading panels of a Docker resource overview: one titled panel of field skeletons per title. */
export const PlatformDetailPanelsLoading = ({
  titles,
  fieldCount = 4
}: {
  titles: readonly string[]
  fieldCount?: number
}) => (
  <>
    {titles.map(title => (
      <PlatformDetailPanel
        key={title}
        title={title}
      >
        <DetailFields
          loading
          fields={loadingDetailFields(fieldCount)}
        />
      </PlatformDetailPanel>
    ))}
  </>
)
