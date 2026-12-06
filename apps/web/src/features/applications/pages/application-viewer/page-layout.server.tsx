import type { ReactNode } from 'react'
import { AppLoadingDisplayContext } from '@/features/applications/detail/app-loading-display-context'
import { ResourceNavigationMotionScope } from '@/shared/ui/resource-navigation-motion-scope'
import { getApplicationLoadingDisplaySize } from '../shared/application-page-data.server'

export const ApplicationViewerRouteLayout = async ({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ slug: string }>
}) => {
  const { slug } = await params
  return (
    <AppLoadingDisplayContext value={getApplicationLoadingDisplaySize(slug)}>
      <ResourceNavigationMotionScope key={slug}>{children}</ResourceNavigationMotionScope>
    </AppLoadingDisplayContext>
  )
}
