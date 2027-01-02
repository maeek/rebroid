'use client'

import { useCallback, useRef, useState, type ReactNode } from 'react'
import { IconRefresh } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { useImmediateSave } from '@/hooks/use-immediate-save'
import { useStreamed } from '@/hooks/use-streamed'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import {
  previewFeatureImpactAction,
  refreshFeatureSupportAction,
  retryFeatureSynchronizationAction,
  updateFeatureFlagsAction
} from '@/server/orchestrator/settings/actions'
import { ActionResultError, unwrapActionResult, type ActionResult } from '@/shared/actions/action-result'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { pagePath } from '@/shared/navigation/path'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { ResourceLink } from '@/shared/ui/resource-link'
import { egressUserHref } from '../egress-user-href'
import { disablingStopsWork } from './feature-dependencies'
import { featureLabel } from './feature-presentation'
import { getEffectiveFeatureStatus } from './feature-status'
import { FeaturesList } from './features-list'
import type { EgressRoutedDevice } from '@/shared/contracts/egress-gateways'
import type {
  FeatureDisableImpact,
  FeatureFlagKey,
  FeatureFlagManifest,
  FeatureFlagState
} from '@/shared/contracts/feature-flags'
import type { PageRead, Streamed } from '@/shared/model/streamed'

// How often the page reloads the manifest while a turned-off feature still stops what it ran.
const teardownPollMs = 3000

const FeaturesPageLayout = ({ children, actions }: { children: ReactNode; actions?: ReactNode }) => {
  const t = useTranslations('platformFeatures.page')
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        page='/admin/system/features'
        description={t('description')}
        actions={actions}
      />
      <PageContent>{children}</PageContent>
    </StandardPage>
  )
}

const DisplayServiceWaitingNotice = ({ features }: { features: FeatureFlagState[] }) => {
  const t = useTranslations('platformFeatures')
  const waiting = features.filter(
    feature => feature.owner === 'display' && getEffectiveFeatureStatus(feature, t).kind === 'waiting'
  ).length
  if (!waiting) return null
  return (
    <Notice
      tone='warning'
      title={t('displayWaiting.title', { count: waiting })}
      description={t('displayWaiting.description')}
      actions={<ResourceLink href={pagePath('/admin/android/display')}>{t('displayWaiting.action')}</ResourceLink>}
    />
  )
}

const RoutedDevicesNotice = ({ devices }: { devices: EgressRoutedDevice[] }) => {
  const t = useTranslations('platformFeatures.routedDevices')
  return (
    <Notice
      tone='warning'
      title={t('title')}
      description={t('description')}
    >
      <ul
        aria-label={t('listLabel')}
        className='mt-2 flex flex-wrap gap-x-4 gap-y-1'
      >
        {devices.map(device => (
          <li key={device.id}>
            <ResourceLink href={egressUserHref(device)}>{device.name}</ResourceLink>
          </li>
        ))}
      </ul>
    </Notice>
  )
}

const impactMessages = {
  'managed-device': 'impact.managedDevices',
  'external-device': 'impact.externalDevices',
  'container-workspace': 'impact.containerWorkspaces',
  'remote-desktop-session': 'impact.remoteDesktops',
  agent: 'impact.agents'
} as const satisfies Record<FeatureDisableImpact['impacts'][number]['items'][number]['kind'], string>

const stopsSomething = (impact: FeatureDisableImpact) =>
  impact.features.length > 1 || impact.impacts.some(entry => entry.items.some(item => item.count > 0))

/** Confirms turning off a feature that stops devices or turns off the features that need it. */
const DisableImpactDialog = ({
  impact,
  pending,
  onConfirm,
  onCancel
}: {
  impact: { key: FeatureFlagKey; preview: FeatureDisableImpact } | null
  pending: boolean
  onConfirm: () => void
  onCancel: () => void
}) => {
  const t = useTranslations('platformFeatures')
  const items = impact?.preview.impacts.flatMap(entry => entry.items).filter(item => item.count > 0) ?? []
  const alsoOff = impact?.preview.features.filter(key => key !== impact.key) ?? []
  return (
    <ConfirmMutationDialog
      open={impact !== null}
      tone='warning'
      pending={pending}
      title={impact ? t('impact.title', { feature: featureLabel(impact.key, t) }) : ''}
      description={t(impact?.key === 'feature.agents' ? 'impact.agentsDescription' : 'impact.description')}
      confirmLabel={t('impact.confirm')}
      pendingLabel={t('impact.confirmPending')}
      onConfirm={onConfirm}
      onOpenChange={open => {
        if (!open) onCancel()
      }}
    >
      <ul className='grid list-disc gap-1 pl-5 text-sm'>
        {alsoOff.length ? (
          <li>{t('impact.alsoOff', { features: alsoOff.map(key => featureLabel(key, t)).join(', ') })}</li>
        ) : null}
        {items.map(item => (
          <li key={item.kind}>{t(impactMessages[item.kind], { count: item.count })}</li>
        ))}
      </ul>
    </ConfirmMutationDialog>
  )
}

export const FeaturesPage = ({ initialManifest }: { initialManifest: FeatureFlagManifest }) => {
  const failureText = useFailureText()
  const t = useTranslations('platformFeatures.update')
  const tPage = useTranslations('platformFeatures.page')
  const router = useRouter()
  const [manifest, setManifest] = useState(initialManifest)
  const [routedDevices, setRoutedDevices] = useState<EgressRoutedDevice[]>([])
  const [impact, setImpact] = useState<{ key: FeatureFlagKey; preview: FeatureDisableImpact } | null>(null)
  const manifestAction = useAction<'check' | FeatureFlagKey>()
  const confirming = useAction()
  const [previewKey, setPreviewKey] = useState<FeatureFlagKey | null>(null)
  const { pendingId: pendingKey, savedId, save } = useImmediateSave()
  const changing = useRef(false)
  useValueChange([initialManifest], () =>
    setManifest(current => (initialManifest.revision >= current.revision ? initialManifest : current))
  )
  const tearingDown = manifest.features.some(
    feature => feature.owner !== 'display' && !feature.enabled && feature.syncStatus === 'pending'
  )
  useVisibilityAwareInterval({ enabled: tearingDown, intervalMs: teardownPollMs, task: () => router.refresh() })

  const showFailure = useCallback(
    (error: unknown) =>
      toast({ title: t('failedTitle'), ...failureText.toastFields(error, t('failedFallback')), variant: 'danger' }),
    [failureText, t]
  )

  const applyFeature = useCallback(
    async (key: FeatureFlagKey, enabled: boolean, confirmed = false) => {
      if (changing.current) return
      changing.current = true
      try {
        // Turning off a feature that stops devices says what it stops before it happens.
        if (!enabled && !confirmed && disablingStopsWork(key, manifest.features)) {
          setPreviewKey(key)
          try {
            const preview = unwrapActionResult(await previewFeatureImpactAction([{ key, enabled }]))
            if (stopsSomething(preview)) {
              setImpact({ key, preview })
              return
            }
          } finally {
            setPreviewKey(null)
          }
        }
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
        showFailure(error)
      } finally {
        changing.current = false
      }
    },
    [manifest.features, manifest.revision, router, save, showFailure]
  )
  const updateFeature = useCallback(
    (key: FeatureFlagKey, enabled: boolean) => applyFeature(key, enabled),
    [applyFeature]
  )

  const confirmImpact = async () => {
    if (!impact) return
    await confirming.run(async () => {
      await applyFeature(impact.key, false, true)
      setImpact(null)
    })
  }

  const runManifestAction = (
    action: 'check' | FeatureFlagKey,
    request: () => Promise<ActionResult<FeatureFlagManifest>>
  ) =>
    manifestAction.run(
      async () => {
        setManifest(unwrapActionResult(await request()))
        router.refresh()
      },
      { key: action, failed: t('failedTitle'), fallback: t('failedFallback') }
    )

  return (
    <FeaturesPageLayout
      actions={
        <MutationButton
          type='button'
          variant='outline'
          disabled={manifestAction.pending || confirming.pending}
          pending={manifestAction.pendingKey === 'check'}
          pendingLabel={tPage('checkAgainPending')}
          onClick={() => void runManifestAction('check', refreshFeatureSupportAction)}
        >
          <IconRefresh className='size-4' />
          {tPage('checkAgain')}
        </MutationButton>
      }
    >
      <DisplayServiceWaitingNotice features={manifest.features} />
      {routedDevices.length ? <RoutedDevicesNotice devices={routedDevices} /> : null}
      <FeaturesList
        features={manifest.features}
        pendingKey={
          pendingKey ??
          previewKey ??
          (manifestAction.pendingKey?.startsWith('feature.') ? manifestAction.pendingKey : null)
        }
        savedKey={savedId}
        onUpdate={updateFeature}
        onRetry={key => void runManifestAction(key, () => retryFeatureSynchronizationAction(key))}
      />
      <DisableImpactDialog
        impact={impact}
        pending={confirming.pending}
        onConfirm={() => void confirmImpact()}
        onCancel={() => setImpact(null)}
      />
    </FeaturesPageLayout>
  )
}

/**
 * The page of the features. The console knows them already, so the switches work at once: a change names the revision
 * that it is about, and the orchestrator refuses one that is out of date.
 */
export const FeaturesPageRoute = ({
  source
}: {
  /** Without it the page still loads. */
  source?: Streamed<PageRead<FeatureFlagManifest>>
}) => {
  const t = useTranslations('platformPages.features')
  const { manifest: known } = useFeatureFlags()
  const { data: read } = useStreamed(source, known ? { ok: true as const, data: known } : undefined)
  if (read?.ok) return <FeaturesPage initialManifest={read.data} />
  if (read)
    return (
      <PlatformRouteUnavailable
        page='/admin/system/features'
        failure={read.failure}
        description={t('unavailableDescription')}
      />
    )
  return (
    <FeaturesPageLayout>
      <FeaturesList
        features={[]}
        pendingKey={null}
        onUpdate={() => Promise.resolve()}
        loading
      />
    </FeaturesPageLayout>
  )
}

export const FeaturesPageLoading = () => <FeaturesPageRoute />
