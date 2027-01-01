import { hostname } from 'node:os'
import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { getOrchestratorBaseUrl } from '@/server/orchestrator/config'
import { readWhileOn } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { orchestratorPlatformClient } from './client'
import type {
  OrchestratorHealth,
  ServiceContainer,
  ServiceContainers,
  ServiceHealth
} from '@/shared/contracts/diagnostics'
import type { PlatformContainer } from '@/shared/contracts/platform'
import type { OptionalServicesUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

const composeProjectLabel = 'com.docker.compose.project'
const composeServiceLabel = 'com.docker.compose.service'

const findUnique = (containers: PlatformContainer[], matches: (container: PlatformContainer) => boolean) => {
  const candidates = containers.filter(matches)
  return candidates.length === 1 ? candidates[0] : undefined
}

const endpointHost = (endpoint?: string | null) => {
  if (!endpoint) return undefined
  const url = URL.parse(endpoint)
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.hostname === 'localhost') return undefined
  return /^[a-z0-9][a-z0-9_-]*$/i.test(url.hostname) ? url.hostname : undefined
}

const isLoopbackEndpoint = (endpoint: string) =>
  ['localhost', '127.0.0.1', '[::1]'].includes(URL.parse(endpoint)?.hostname ?? '')

const containerReference = (container?: PlatformContainer): ServiceContainer | undefined =>
  container && { id: container.id, name: container.names[0] ?? container.shortId }

export const resolveServiceContainers = (
  containers: PlatformContainer[],
  {
    webHostname,
    orchestratorEndpoint,
    displayEndpoint,
    displayHealth,
    settings
  }: {
    webHostname: string
    orchestratorEndpoint: string
    displayEndpoint?: string
    displayHealth?: ServiceHealth
    settings?: Partial<OptionalServicesUiSettings>
  }
): ServiceContainers => {
  const named = (name: string) => findUnique(containers, container => container.names.includes(name))
  const identified = (id: string) =>
    findUnique(containers, container => container.id === id || container.shortId === id)
  const web = identified(webHostname) ?? named(webHostname)
  const webProject = web?.labels[composeProjectLabel]
  const composeContainer = (project: string | undefined, service: string) =>
    project
      ? findUnique(
          containers,
          container =>
            container.labels[composeProjectLabel] === project && container.labels[composeServiceLabel] === service
        )
      : undefined
  const endpointContainer = (endpoint: string | null | undefined, project: string | undefined, service: string) => {
    const host = endpointHost(endpoint)
    if (!host) return undefined
    if (host === service && project) return composeContainer(project, service)
    return named(host)
  }

  // The app image runs the orchestrator in web's own container, reached over loopback.
  const orchestrator = isLoopbackEndpoint(orchestratorEndpoint)
    ? web
    : endpointContainer(orchestratorEndpoint, webProject, 'orchestrator')
  const project = orchestrator?.labels[composeProjectLabel]
  const displayDetails = displayHealth?.details
  let display = endpointContainer(displayEndpoint, project, 'display-sidecar')
  if (typeof displayDetails?.containerId === 'string') {
    display = identified(displayDetails.containerId)
  } else if (typeof displayDetails?.containerName === 'string') {
    display = named(displayDetails.containerName)
  }
  const firewallEndpoint = settings?.firewall?.endpoint
  const firewall =
    firewallEndpoint === '/run/rebroid-firewall/agent.sock'
      ? composeContainer(project, 'firewall-agent')
      : endpointContainer(firewallEndpoint, project, 'firewall-agent')

  return {
    orchestrator: containerReference(orchestrator),
    display: containerReference(display),
    externalAdb: containerReference(composeContainer(project, 'external-adb')),
    firewall: containerReference(firewall),
    ocr: containerReference(endpointContainer(settings?.ocr?.endpoint, project, 'ocr-sidecar'))
  }
}

const loadConnectionContainers = async (health: OrchestratorHealth | null) => {
  if (!health?.services.docker?.ok) return []
  await requireActingAdmin()

  // These links are optional, so Docker inventory should not delay service diagnostics for long.
  const result = await readOrchestratorPage(
    () =>
      readWhileOn(
        'feature.docker',
        () => orchestratorPlatformClient.listPlatformContainers(localDockerHostId, AbortSignal.timeout(2_000)),
        []
      ),
    { allowMissing: true }
  )
  return result.ok && Array.isArray(result.data) ? result.data : null
}

/**
 * Inputs may be pending reads: the Docker inventory starts at once and only the name resolution waits for them, so
 * the page pays for the slower of the two instead of their sum.
 */
export const readServiceContainers = async (
  health: OrchestratorHealth | null,
  {
    displayHealth: displayHealthInput = health?.services.display,
    settings: settingsInput
  }: {
    displayHealth?: ServiceHealth | Promise<ServiceHealth>
    settings?: Partial<OptionalServicesUiSettings> | Promise<Partial<OptionalServicesUiSettings>>
  } = {}
): Promise<ServiceContainers | null> => {
  const [containers, displayHealth, settings] = await Promise.all([
    loadConnectionContainers(health),
    displayHealthInput,
    settingsInput
  ])
  if (containers === null) return null
  if (!containers.length) return {}

  return resolveServiceContainers(containers, {
    webHostname: hostname(),
    orchestratorEndpoint: getOrchestratorBaseUrl(),
    displayEndpoint: process.env.DISPLAY_SIDECAR_INTERNAL_BASE_URL ?? 'http://rebroid-display-sidecar:8000',
    displayHealth,
    settings
  })
}

export const loadServiceContainers = async (...args: Parameters<typeof readServiceContainers>) =>
  (await readServiceContainers(...args)) ?? {}

export const loadEndpointContainerId = async (health: OrchestratorHealth, endpoint: string) => {
  const host = endpointHost(endpoint)
  if (!host) return undefined

  const containers = await loadConnectionContainers(health)
  return findUnique(containers ?? [], container => container.names.includes(host))?.id
}
