import type { ReactNode } from 'react'
import { notFound } from 'next/navigation'
import { AppPageFailure } from '@/features/applications/components/app-page-failure'
import { AppViewerPage } from '@/features/applications/detail/app-page'
import { AppTechnicalDetails } from '@/features/applications/detail/app-resource-home'
import {
  getApplicationPageData,
  getApplicationSectionData
} from '@/features/applications/pages/shared/application-page-data.server'
import { loadApplicationActivity } from '@/server/audit/application-activity-query'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { PageTop } from '@/shared/ui/page/page-top'
import { loadInspectedContainerCommand } from './page-data.server'
import type { AuditSearchParams } from '@/shared/contracts/audit'
import type { Route } from 'next'

/** The device's page around its sections: the viewer, heading and tabs, read once and kept while the sections change. */
export const ApplicationViewerFrameEntry = async ({ slug, children }: { slug: string; children: ReactNode }) => {
  const result = await getApplicationPageData(slug)
  if (result.failure) return <AppPageFailure failure={result.failure} />
  return (
    <AppViewerPage
      key={result.data.app.id}
      {...result.data}
    >
      {children}
    </AppViewerPage>
  )
}

type SectionParams = { params: Promise<{ slug: string }> }

export const ApplicationActivityEntry = async ({
  params,
  searchParams,
  renderActivity
}: SectionParams & {
  searchParams: Promise<AuditSearchParams>
  renderActivity: (
    props: Awaited<ReturnType<typeof loadApplicationActivity>> & {
      application: { id: string; name: string; href: Route }
    }
  ) => ReactNode
}) => {
  const [{ app, isAdmin }, search] = await Promise.all([getApplicationSectionData((await params).slug), searchParams])
  if (!isAdmin) notFound()
  // The frame reports a device that could not be read.
  if (!app) return <PageTop />
  const activity = await loadApplicationActivity(app.id, search)
  return (
    <>
      <PageTop />
      {renderActivity({
        ...activity,
        application: { id: app.id, name: app.name, href: appResourceHref(app.id, 'activity') }
      })}
    </>
  )
}

/** The technical details, whose container command only the server can read. */
export const ApplicationDiagnosticsEntry = async ({ params }: SectionParams) => {
  const { app, isAdmin } = await getApplicationSectionData((await params).slug)
  return (
    <>
      <PageTop />
      <AppTechnicalDetails
        inspectedCommand={
          isAdmin && app?.containerId ? await loadInspectedContainerCommand(app.containerId) : undefined
        }
      />
    </>
  )
}
