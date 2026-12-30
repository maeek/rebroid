import { FeaturesPage, FeaturesPageLoading } from '@/features/platform/features/features-page'
import { DockerOverviewPageClient } from '@/features/platform/pages/docker-overview/page-client'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { previewFeature, usagePreviewFeatures } from '@/shared/testing/preview-features'
import { OrchestratorServicePage } from './infrastructure-service-page'
import { ServiceSettingsPage } from './service-settings-page'
import { PlatformServicesPage } from './services-page'
import { ServicesInventorySkeleton } from './services-page-skeleton'
import type { OrchestratorHealth, ServiceHealth } from '@/shared/contracts/diagnostics'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

export const inventoryPreviewManifest: FeatureFlagManifest = {
  revision: 1,
  features: [...usagePreviewFeatures, previewFeature('feature.external-devices', 'android-apps')]
}

const vmDescription =
  'Adds the Virtual machines pages to Administration and Machines. Hosts are added under Administration → Virtual machines → Hosts.'

export const servicesPreviewManifest = (all = false, noVmHost = false): FeatureFlagManifest => ({
  revision: 1,
  features: [
    ...usagePreviewFeatures,
    ...(noVmHost
      ? [
          {
            ...previewFeature('feature.virtual-machines', 'virtual-machines', vmDescription),
            enabled: false,
            supported: true,
            effective: false
          }
        ]
      : []),
    {
      ...previewFeature('feature.ocr', 'automations', 'OCR-backed automation perception.'),
      enabled: all,
      supported: all,
      ...(!all && {
        support: { status: 'not_configured' as const, message: 'OCR URL not configured. Set OCR_SIDECAR_BASE_URL.' }
      }),
      effective: all
    },
    {
      ...previewFeature('feature.firewall', 'network-policy', 'Host firewall policy enforcement.'),
      enabled: all,
      effective: all
    },
    {
      ...previewFeature(
        'feature.egress-gateways',
        'network-policy',
        'Route device internet traffic through VPN containers on the host.'
      ),
      enabled: all,
      effective: all,
      dependencies: ['feature.firewall']
    },
    previewFeature('feature.image-builder', 'container-images', 'Custom managed container image builds.'),
    {
      ...previewFeature('feature.display-virtual', 'display', 'Extra virtual displays in the device viewer.'),
      enabled: false,
      effective: false,
      syncStatus: 'failed' as const
    },
    {
      ...previewFeature('feature.ai', 'automations', 'AI providers, device-agent tasks, and workflow drafting.'),
      enabled: false,
      effective: false
    },
    {
      ...previewFeature('feature.workflows', 'automations', 'Workflow editing, manual runs, and scheduled triggers.'),
      disablePolicy: 'drain_active'
    },
    previewFeature('feature.resource-quota', 'android-apps', 'Per-user open app, CPU, memory, and session limits.'),
    {
      ...previewFeature('feature.display-webrtc', 'display', 'Live viewer streaming over WebRTC.'),
      disablePolicy: 'drain_active'
    }
  ]
})

export const FeaturesPreview = ({ loading = false, noVmHost = false }: { loading?: boolean; noVmHost?: boolean }) => (
  <FeatureFlagsProvider manifest={servicesPreviewManifest(false, noVmHost)}>
    {loading ? <FeaturesPageLoading /> : <FeaturesPage initialManifest={servicesPreviewManifest(false, noVmHost)} />}
  </FeatureFlagsProvider>
)

export const InfrastructureServicePreview = ({
  serviceId,
  unavailable = false
}: {
  serviceId: 'orchestrator' | 'docker'
  unavailable?: boolean
}) =>
  serviceId === 'docker' ? (
    <DockerOverviewPageClient
      health={{
        value: unavailable ? { ok: false, failure: { kind: 'unavailable' } } : { ok: true, data: servicesPreviewHealth }
      }}
    />
  ) : (
    <OrchestratorServicePage
      apiUrl='http://orchestrator:4100'
      source={{
        value: unavailable
          ? { initialHealth: null }
          : {
              initialHealth: servicesPreviewHealth,
              pendingContainers: Promise.resolve({
                orchestrator: { id: 'preview-orchestrator-container', name: 'rebroid-orchestrator' }
              })
            }
      }}
    />
  )

export const ServicesPreview = ({
  all = false,
  loading = false,
  unavailable = false,
  vmHosts = false
}: {
  all?: boolean
  loading?: boolean
  unavailable?: boolean
  vmHosts?: boolean
}) => (
  <FeatureFlagsProvider manifest={servicesPreviewManifest(all)}>
    {loading ? (
      <ServicesInventorySkeleton />
    ) : (
      <PlatformServicesPage
        source={{
          value: {
            initialHealth: servicesPreviewHealthFor(unavailable, vmHosts),
            initialSettings: defaultOrchestratorUiSettings
          }
        }}
      />
    )}
  </FeatureFlagsProvider>
)

export const OcrServiceSettingsPreview = () => (
  <FeatureFlagsProvider manifest={servicesPreviewManifest(true)}>
    <ServiceSettingsPage
      serviceId='ocr'
      health={{ value: { ok: true, status: 'healthy', message: 'OCR sidecar is reachable.' } }}
      initialSettings={{ ...defaultOrchestratorUiSettings.services.ocr, endpoint: 'http://ocr-sidecar:4300' }}
      container={{ value: { id: 'preview-ocr-container', name: 'rebroid-ocr-sidecar' } }}
    />
  </FeatureFlagsProvider>
)

export const servicesPreviewHealth: OrchestratorHealth = {
  ok: false,
  docker: true,
  runtime: true,
  display: true,
  firewall: false,
  ocr: false,
  services: {
    orchestrator: { ok: true, status: 'healthy', message: 'Orchestrator API is responding.' },
    docker: { ok: true, status: 'healthy', message: 'Docker API is reachable.' },
    runtime: { ok: true, status: 'healthy', message: 'Runtime supports privileged app containers.' },
    display: { ok: true, status: 'healthy', message: 'Display sidecar API is responding.' },
    firewall: { ok: false, status: 'offline', message: 'Firewall agent could not be reached.' },
    ocr: { ok: false, status: 'disabled', message: 'OCR is disabled.' }
  }
}

const vmHostEntry = (
  hostId: string,
  name: string,
  kind: 'local' | 'agent' | 'ssh',
  health: Pick<ServiceHealth, 'ok' | 'status' | 'message'>,
  console?: { sshSession: 'open' | 'idle'; lastFailure: { reason: string; at: string } | null }
): ServiceHealth => ({
  ...health,
  details: { hostId, name, kind, ...(console && { console }) }
})

const servicesPreviewHealthWithHosts: OrchestratorHealth = {
  ...servicesPreviewHealth,
  services: {
    ...servicesPreviewHealth.services,
    libvirt: {
      local: vmHostEntry('local', 'This host', 'local', { ok: true, status: 'healthy', message: 'Connected' }),
      lab: vmHostEntry('lab', 'Lab server', 'agent', {
        ok: false,
        status: 'offline',
        message: 'The host is unreachable.'
      }),
      rack: vmHostEntry('rack', 'Rack server', 'agent', {
        ok: true,
        status: 'healthy',
        message: 'Connected without KVM'
      }),
      attic: vmHostEntry(
        'attic',
        'Attic server',
        'ssh',
        { ok: true, status: 'healthy', message: 'Connected' },
        {
          sshSession: 'open',
          lastFailure: { reason: 'console_forwarding_refused', at: '2026-12-17T10:00:00.000Z' }
        }
      )
    }
  }
}

function servicesPreviewHealthFor(unavailable: boolean, vmHosts: boolean) {
  if (unavailable) return null
  return vmHosts ? servicesPreviewHealthWithHosts : servicesPreviewHealth
}
