'use client'

import { useCallback, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { useImmediateSave } from '@/hooks/use-immediate-save'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { updateFeatureFlagsAction } from '@/server/orchestrator/settings/actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { getEffectiveFeatureStatus } from './feature-status'
import { FeaturesList } from './features-list'
import type { EgressRoutedDevice } from '@/shared/contracts/egress-gateways'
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

const RoutedDevicesNotice = ({ devices }: { devices: EgressRoutedDevice[] }) => (
  <Notice
    tone='warning'
    title='Devices still use egress gateways'
    description='Turning this off would send their traffic out directly. Set each device to Direct on its Network tab first.'
  >
    <ul
      aria-label='Devices using egress gateways'
      className='mt-2 flex flex-wrap gap-x-4 gap-y-1'
    >
      {devices.map(device => (
        <li key={device.id}>
          <ResourceLink href={appResourceHref(device.id, 'network')}>{device.name}</ResourceLink>
        </li>
      ))}
    </ul>
  </Notice>
)

export const FeaturesPage = ({ initialManifest }: { initialManifest: FeatureFlagManifest }) => {
  const failureText = useFailureText()
  const router = useRouter()
  const [manifest, setManifest] = useState(initialManifest)
  const [routedDevices, setRoutedDevices] = useState<EgressRoutedDevice[]>([])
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
          const updated = unwrapActionResult(
            await updateFeatureFlagsAction({
              revision: manifest.revision,
              // The orchestrator also turns off the enabled features that need one turned off.
              changes: [{ key, enabled }]
            })
          )
          setManifest(updated)
          setRoutedDevices([])
          router.refresh()
        })
      } catch (error) {
        router.refresh()
        const devices = error instanceof ActionResultError ? error.failure.devices : undefined
        if (devices?.length) {
          setRoutedDevices(devices)
          return
        }
        toast({
          title: 'Could not update feature',
          ...failureText.toastFields(error, 'Refresh to check the current feature setting.'),
          variant: 'danger'
        })
      } finally {
        changing.current = false
      }
    },
    [failureText, manifest.revision, router, save]
  )
  return (
    <FeaturesPageLayout>
      <DisplayServiceWaitingNotice features={manifest.features} />
      {routedDevices.length ? <RoutedDevicesNotice devices={routedDevices} /> : null}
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
