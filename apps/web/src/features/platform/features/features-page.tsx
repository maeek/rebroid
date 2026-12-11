'use client'

import { useCallback, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Notice } from '@/components/ui/notice'
import { useImmediateSave } from '@/hooks/use-immediate-save'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { failureToastFields } from '@/lib/error-utils'
import { updateFeatureFlagsAction } from '@/server/orchestrator/settings/actions'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { getEffectiveFeatureStatus } from './feature-status'
import { FeaturesList } from './features-list'
import type { FeatureFlagKey, FeatureFlagManifest, FeatureFlagState } from '@/shared/contracts/feature-flags'

const FeaturesPageLayout = ({ children }: { children: ReactNode }) => (
  <StandardPage className='gap-2'>
    <PageHeader
      section={{ label: 'Administration', href: '/admin' }}
      title='Feature management'
      description='Turn platform capabilities on or off. Each switch applies immediately.'
    />
    <PageContent>{children}</PageContent>
  </StandardPage>
)

const DisplayServiceWaitingNotice = ({ features }: { features: FeatureFlagState[] }) => {
  const waiting = features.filter(feature => getEffectiveFeatureStatus(feature).kind === 'waiting').length
  if (!waiting) return null
  return (
    <Notice
      tone='warning'
      title={
        waiting === 1
          ? '1 change is waiting for the managed display service'
          : `${waiting} changes are waiting for the managed display service`
      }
      description='They apply as soon as the service is reachable and acknowledges them.'
      actions={<ResourceLink href='/platform/casting'>Open display service</ResourceLink>}
    />
  )
}

export const FeaturesPage = ({ initialManifest }: { initialManifest: FeatureFlagManifest }) => {
  const router = useRouter()
  const [manifest, setManifest] = useState(initialManifest)
  const { pendingId: pendingKey, savedId, save } = useImmediateSave()
  const changing = useRef(false)
  useValueChange([initialManifest], () =>
    setManifest(current => (initialManifest.revision >= current.revision ? initialManifest : current))
  )
  const updateFeature = useCallback(
    async (key: FeatureFlagKey, enabled: boolean) => {
      if (changing.current) return
      changing.current = true
      try {
        await save(key, async () => {
          const updated = await updateFeatureFlagsAction({ revision: manifest.revision, changes: [{ key, enabled }] })
          setManifest(updated)
          router.refresh()
        })
      } catch (error) {
        router.refresh()
        toast({
          title: 'Could not update feature',
          ...failureToastFields(error, 'Refresh to check the current feature setting.'),
          variant: 'danger'
        })
      } finally {
        changing.current = false
      }
    },
    [manifest.revision, router, save]
  )
  return (
    <FeaturesPageLayout>
      <DisplayServiceWaitingNotice features={manifest.features} />
      <FeaturesList
        features={manifest.features}
        pendingKey={pendingKey}
        savedKey={savedId}
        onUpdate={updateFeature}
      />
    </FeaturesPageLayout>
  )
}

export const FeaturesPageLoading = () => {
  const { manifest } = useFeatureFlags()
  return (
    <FeaturesPageLayout>
      <FeaturesList
        features={manifest?.features ?? []}
        pendingKey={null}
        onUpdate={() => Promise.resolve()}
        loading
      />
    </FeaturesPageLayout>
  )
}
