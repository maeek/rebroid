import { useTranslations } from 'next-intl'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import type { OrchestratorPageFailure } from '@/server/orchestrator/orchestrator-page-read'

const listPages = {
  container: { href: '/runtime/containers', label: 'containers' },
  image: { href: '/runtime/images', label: 'images' },
  network: { href: '/runtime/networks', label: 'networks' },
  volume: { href: '/runtime/volumes', label: 'volumes' }
} as const

export type RuntimeDetailResource = keyof typeof listPages

/** The detail page of a Docker resource that could not be read: missing, or the orchestrator did not answer. */
export const RuntimeDetailUnavailable = ({
  failure,
  resource
}: {
  failure: OrchestratorPageFailure
  resource: RuntimeDetailResource
}) => {
  const t = useTranslations('platformPages.runtimeDetail')
  const pages = useTranslations('shell.navigation.pages')
  const missing = failure.kind === 'missing'
  const list = listPages[resource]
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        section={{ label: pages('docker') }}
        trail={[{ label: pages(list.label), href: list.href }]}
        title={t(`${resource}.title`)}
        description={t(`${resource}.headerDescription`)}
      />
      <PageContent>
        <PageLoadFailure
          title={missing ? t(`${resource}.notFound`) : t(`${resource}.unavailable`)}
          description={missing ? t('missingDescription') : t('unavailableDescription')}
          requestId={failure.requestId}
          retry={!missing}
          backAction={{ label: t(`${resource}.back`), href: list.href }}
        />
      </PageContent>
    </StandardPage>
  )
}
