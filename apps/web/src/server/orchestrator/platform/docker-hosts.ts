import { getTranslations } from 'next-intl/server'
import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { PublicActionError } from '@/server/errors/public-action-error'
import { defaultLocalHostName, isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { requireFeature } from '../features'
import { OrchestratorRequestError } from '../request'
import { orchestratorPlatformClient } from './client'
import type { OperationErrorCode } from '@/shared/actions/action-result'
import type { DockerHost, DockerHostsRead, DockerHostUnavailable, OnDockerHost } from '@/shared/contracts/platform'
import type { HostChoice } from '@/shared/ui/host-field'

const hostReadTimeoutMs = 8_000

/** The hosts, with Rebroid's own named in the reader's language. */
const listDockerHosts = async (signal?: AbortSignal): Promise<DockerHost[]> => {
  const [hosts, t] = await Promise.all([
    orchestratorPlatformClient.listDockerHosts(signal),
    getTranslations('platform.hosts')
  ])
  return hosts.map(host => (host.isLocal && host.name === defaultLocalHostName ? { ...host, name: t('local') } : host))
}

/** The Docker hosts and their states for an administrator, Rebroid's own first. */
export const readDockerHostList = async (response?: 'api'): Promise<DockerHost[]> => {
  await requireActingAdmin(response)
  await requireFeature('feature.docker', response)
  return listDockerHosts()
}

/** The same for a form that chooses among them. */
export const readDockerHostChoices = async (): Promise<HostChoice[]> =>
  (await readDockerHostList()).map(({ id, name, state }) => ({ id, name, connected: state === 'connected' }))

const unavailable = ({ id, name }: DockerHost, reason: string | null): DockerHostUnavailable => ({ id, name, reason })

/** What the orchestrator said about the host. A request it never answered says nothing about one. */
const failureReason = ({ details, message }: OrchestratorRequestError) => (details?.transport ? null : message)

/**
 * Reads a list from every connected Docker host at once and joins the rows. A host that is away or fails is named
 * instead of failing the list, unless it is the only one.
 */
export const readDockerHosts = async <Row>(
  read: (hostId: string, signal: AbortSignal) => Promise<Row[]>,
  signal?: AbortSignal
): Promise<DockerHostsRead & { rows: OnDockerHost<Row>[] }> => {
  const hosts = await listDockerHosts(signal)
  const isOnlyHost = hosts.length === 1

  const readHost = async (host: DockerHost): Promise<OnDockerHost<Row>[] | DockerHostUnavailable> => {
    if (!isOnlyHost && host.state !== 'connected') return unavailable(host, host.reason)
    const deadline = AbortSignal.timeout(hostReadTimeoutMs)
    try {
      const rows = await read(host.id, signal ? AbortSignal.any([signal, deadline]) : deadline)
      return rows.map(row => ({ ...row, hostId: host.id, hostName: host.name }))
    } catch (error) {
      if (isOnlyHost || signal?.aborted || !(error instanceof OrchestratorRequestError)) throw error
      return unavailable(host, failureReason(error))
    }
  }

  const answers = await Promise.all(hosts.map(readHost))
  return {
    rows: answers.flatMap(answer => (Array.isArray(answer) ? answer : [])),
    hosts: hosts.map(({ id, name }) => ({ id, name })),
    unavailableHosts: answers.flatMap(answer => (Array.isArray(answer) ? [] : [answer]))
  }
}

/** Asks every connected Docker host the same. Fails only when none of them answers. */
export const checkEveryDockerHost = async <Answer>(ask: (hostId: string) => Promise<Answer>) => {
  await requireFeature('feature.docker', 'api')
  const hosts = await listDockerHosts()
  const failures: unknown[] = []
  const unavailableHosts: DockerHostUnavailable[] = []
  const answers = await Promise.all(
    hosts.map(async host => {
      if (!host.isLocal && host.state !== 'connected') {
        unavailableHosts.push(unavailable(host, host.reason))
        return []
      }
      try {
        return [await askDockerHost(host.id, () => ask(host.id))]
      } catch (error) {
        failures.push(error)
        unavailableHosts.push(unavailable(host, error instanceof PublicActionError ? error.message : null))
        return []
      }
    })
  )
  if (failures.length > 0 && answers.every(answer => answer.length === 0)) throw failures[0]
  return { answers: answers.flat(), unavailableHosts }
}

/** The refusals shown in their own words, with the code an action answers. */
const spokenRefusals = new Map<string, OperationErrorCode>([
  ['conflict', 'conflict'],
  ['unavailable', 'upstream_unavailable']
])

/**
 * Runs a request about one Docker host. A refusal is shown in the words of the orchestrator, such as that Rebroid cannot
 * stop itself. Those of another host also say when a change may have been made although its answer was lost.
 */
export const askDockerHost = async <T>(hostId: string, ask: () => Promise<T>): Promise<T> => {
  try {
    return await ask()
  } catch (error) {
    if (!(error instanceof OrchestratorRequestError)) throw error
    const code = spokenRefusals.get(error.details?.code ?? '')
    if (!code || (isLocalDockerHost(hostId) && code !== 'conflict')) throw error
    throw new PublicActionError(error.message, { code, status: error.status })
  }
}
