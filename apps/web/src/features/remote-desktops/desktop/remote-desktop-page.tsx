'use client'

import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { RemoteDesktopFrame, type RemoteDesktopFrameProps } from './remote-desktop-frame'
import { RemoteDesktopSection } from './remote-desktop-section'
import type { RemoteDesktopView } from '@/shared/model/machines/remote-desktop'

/** A remote desktop's whole page in one piece, for previews and tests: the frame with one section. */
export const RemoteDesktopPage = ({
  view = 'overview',
  available,
  ...frame
}: Omit<RemoteDesktopFrameProps, 'children' | 'view' | 'available'> & {
  view?: RemoteDesktopView
  available: boolean
}) => (
  <RemoteDesktopFrame
    {...frame}
    available={{ value: available }}
    view={view}
  >
    <RemoteDesktopSection view={view} />
  </RemoteDesktopFrame>
)

export const RemoteDesktopPageFailure = ({ requestId }: { requestId?: string }) => {
  const t = useTranslations('remoteDesktops.page')
  return (
    <StandardPage>
      <PageHeader page='/machines/remote/[id]' />
      <PageContent>
        <PageLoadFailure
          requestId={requestId}
          title={t('loadFailed.title')}
          description={t('loadFailed.description')}
          backAction={{ label: t('backToMachines'), href: pagePath('/machines'), variant: 'ghost' }}
        />
      </PageContent>
    </StandardPage>
  )
}
