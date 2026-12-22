import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import type { OrchestratorPageFailure } from '@/server/orchestrator/orchestrator-page-read'
import type { AppPath } from '@/shared/navigation/pages'

const resourceLists = {
  container: '/admin/docker/containers',
  image: '/admin/docker/images',
  network: '/admin/docker/networks',
  volume: '/admin/docker/volumes'
} as const

export type RuntimeDetailResource = keyof typeof resourceLists

/** The detail page of a Docker resource that could not be read: missing, or the orchestrator or the engine did not answer. */
export const RuntimeDetailUnavailable = ({
  failure,
  page,
  resource
}: {
  failure: OrchestratorPageFailure
  page: AppPath
  resource: RuntimeDetailResource
}) => {
  const t = useTranslations('platformPages.runtimeDetail')
  const tUnavailable = useTranslations('sharedUi.platformUnavailable')
  const missing = failure.kind === 'missing'
  const unavailableDescription = failure.engineUnavailable
    ? tUnavailable('engineDescription')
    : t('unavailableDescription')
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        page={page}
        description={t(`${resource}.headerDescription`)}
      />
      <PageContent>
        <PageLoadFailure
          title={missing ? t(`${resource}.notFound`) : t(`${resource}.unavailable`)}
          description={missing ? t('missingDescription') : unavailableDescription}
          requestId={failure.requestId}
          retry={!missing}
          backAction={{ label: t(`${resource}.back`), href: pagePath(resourceLists[resource]) }}
        />
      </PageContent>
    </StandardPage>
  )
}
