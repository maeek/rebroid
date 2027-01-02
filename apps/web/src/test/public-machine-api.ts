import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, vi } from 'vitest'
import { toActionError } from '@/server/actions/safe-action'
import { issueApiToken } from '@/server/auth/api-tokens'
import { authenticateAssistant, connectAssistant } from '@/server/auth/assistants'
import { clearFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { dispatchPublicRequest } from '@/server/public-api/dispatch'
import { errorResponse } from '@/server/public-api/error-response'
import { namedActions } from '@/server/public-api/named-actions'
import { runNamedAction } from '@/server/public-api/run-operation'
import { fullAssistantAccess, type AssistantAccess } from '@/shared/model/settings/assistant-access'
import { previewFeature } from '@/shared/testing/preview-features'
import { completeTestAdministratorSetup } from './test-administrator'
import type { ApiTokenActor } from '@/server/auth/token-credential'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

export const workflowId = '24cf9868-73dd-470b-bcd3-7ccd0a4ad7a9'
export const androidWorkflowId = '3e1f43c5-0f0c-4bb9-b0c2-6f2b4a1f2f10'
export const runId = '596f2516-d545-4083-aeb6-75ddbb9520a4'
export const target = { kind: 'virtual-machine', hostId: 'lab', uuid: 'a0000000-0000-4000-8000-000000000001' } as const

export const definitionFor = (type: WorkflowMachineType) => ({
  apiVersion: 'rebroid.io/automation/v3',
  kind: 'Workflow',
  metadata: { name: 'Nightly' },
  spec: {
    inputs: [{ key: 'machine', type, required: true }],
    steps: [{ id: 'start', uses: type === 'android' ? 'android.key' : 'machine.start', with: {} }]
  }
})
const workflowFor = (id: string, type: WorkflowMachineType) => ({
  id,
  ownerUserId: 'admin',
  name: 'Nightly',
  description: null,
  tags: [],
  definition: definitionFor(type),
  yaml: '',
  machineInputs: [{ key: 'machine', type }],
  lastRunAt: null,
  lastRunId: null,
  lastStatus: 'never_run',
  lastError: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
})
export const schedule = {
  id: 'schedule',
  ownerUserId: 'admin',
  name: 'Nightly',
  description: null,
  automationId: workflowId,
  target,
  targetDeviceId: target.uuid,
  profileMode: null,
  profileName: null,
  enabled: true,
  tags: [],
  triggerType: 'schedule',
  triggerConfig: { cronExpression: '0 2 * * *' },
  lastRunAt: null,
  lastRunId: null,
  nextRunAt: null,
  lastStatus: 'never_run',
  lastError: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
}
export const listener = {
  id: 'listener',
  revision: 1,
  configuredSecrets: [],
  workflowId,
  target,
  targetDeviceId: target.uuid,
  startPolicy: 'require-running',
  mappings: {}
}
export const webhook = {
  id: 'webhook',
  name: 'Release',
  enabled: false,
  allowedMethods: ['POST'],
  expiresAt: null,
  affectedWorkflows: ['Nightly'],
  listeners: [listener]
}
const commands = [
  { uses: 'machine.start', needs: ['start'] },
  { uses: 'android.key', needs: ['android'] }
].map(command => ({
  ...command,
  label: '',
  description: '',
  requiredPermissions: ['automations:run'],
  administratorOnly: false,
  inputSchema: {},
  outputs: [],
  editor: {}
}))

export const features = {
  revision: 1,
  features: (['feature.workflows', 'feature.virtual-machines', 'feature.docker'] as const).map(key =>
    previewFeature(key, 'automations')
  )
}
export const machine = {
  hostId: target.hostId,
  uuid: target.uuid,
  name: 'debian',
  state: 'running',
  stateReason: 'booted',
  vcpus: null,
  memoryBytes: null,
  firmware: null,
  autostart: false,
  persistent: true,
  restartNeeded: false,
  ownerUserId: 'admin',
  tags: [],
  note: '',
  displayName: null,
  icon: null,
  osIcon: null
}

/** Everything that the administrator allows, without these actions. */
export const accessWithout = (...rules: AssistantRuleId[]): AssistantAccess => ({
  ...fullAssistantAccess,
  assistantRules: { ...fullAssistantAccess.assistantRules, ...Object.fromEntries(rules.map(rule => [rule, false])) }
})

/**
 * The public API as a caller reaches it, with a database of its own and an orchestrator that answers from `answers`.
 * A spec that uses it mocks `next/cache` and the `connection` of `next/server`.
 */
export const usePublicMachineApi = () => {
  let directory: string
  const api = {
    answers: {} as Record<string, unknown>,
    /** What the orchestrator was asked to change. */
    changes: [] as { path: string; body: unknown }[],
    /** What was read from it, and with which scope of machines. */
    reads: [] as { path: string; scope: string | null }[],
    identity: {} as Parameters<typeof issueApiToken>[0],
    tokenFor: (scopes: readonly ApiTokenScope[]) =>
      issueApiToken(api.identity, { name: 'token', scopes: [...scopes], expiryDays: 7 }).credential,
    /** An AI assistant of the administrator, which may do everything that the rules allow unless told otherwise. */
    connect(access: AssistantAccess | null = null) {
      const { assistant, credential } = connectAssistant(api.identity, {
        name: 'Claude',
        tool: 'claudeCode',
        access,
        expiryDays: 7
      })
      const request = new Request('https://rebroid.test/api/mcp', {
        headers: { authorization: 'Bearer ' + credential }
      })
      return { id: assistant.id, credential, actor: authenticateAssistant(request) }
    },
    /** What an assistant does over MCP, named as the request that a script would send. */
    async ask({ actor }: { actor: ApiTokenActor }, method: string, path: string, body?: object) {
      const url = new URL('https://rebroid.test' + path)
      const sent = new Map(Object.entries(body ?? {}))
      const found = namedActions.flatMap(action => {
        const params = action.op.method === method && action.op.match(url.pathname.slice(1).split('/'))
        const named = Object.entries(action.when ?? {}).every(([field, value]) => sent.get(field) === value)
        return params && named ? [{ action, params }] : []
      })[0]
      if (!found) throw new Error(`No action for ${method} ${path}.`)
      try {
        const query = Object.fromEntries(url.searchParams)
        const result = await runNamedAction(found.action, { params: found.params, query, body }, actor)
        return { status: found.action.op.status ?? 200, body: result as { error?: { code: string; message: string } } }
      } catch (error) {
        const response = errorResponse(toActionError(error, 'request'), 'request', new Headers())
        return {
          status: response.status,
          body: (await response.json()) as { error: { code: string; message: string } }
        }
      }
    },
    async send(credential: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
      const response = await dispatchPublicRequest(
        new Request('https://rebroid.test/api/public/v1' + path, {
          method,
          headers: { authorization: 'Bearer ' + credential, 'content-type': 'application/json', ...headers },
          ...(body !== undefined && { body: JSON.stringify(body) })
        }),
        path.split('?')[0].slice(1).split('/')
      )
      return {
        status: response.status,
        location: response.headers.get('location'),
        body: (await response.json()) as { error?: { code: string; message: string; requestId?: string } }
      }
    }
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-public-vm-'))
    vi.stubEnv('WEB_DATABASE_PATH', join(directory, 'web.sqlite'))
    vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
    clearFeatureManifest()
    api.changes = []
    api.answers = {
      'GET /features': features,
      'GET /virtual-machines/machines': { hosts: [], machines: [machine] },
      'GET /automations/commands': commands,
      [`GET /automations/${workflowId}`]: workflowFor(workflowId, 'virtual-machine'),
      [`GET /automations/${androidWorkflowId}`]: workflowFor(androidWorkflowId, 'android'),
      [`DELETE /automations/${workflowId}`]: workflowFor(workflowId, 'virtual-machine'),
      [`PATCH /automations/${workflowId}`]: workflowFor(workflowId, 'virtual-machine'),
      'POST /automations': workflowFor(workflowId, 'virtual-machine'),
      'POST /automations/validate-yaml': {
        valid: true,
        definition: definitionFor('virtual-machine'),
        yaml: 'kind: Workflow',
        errors: []
      },
      [`POST /automations/${workflowId}/api-runs`]: { id: runId },
      'GET /automations/triggers/schedule': schedule,
      'PATCH /automations/triggers/schedule': schedule,
      'DELETE /automations/triggers/schedule': schedule,
      'POST /automations/triggers': schedule,
      'GET /workflow-webhooks/webhook': webhook,
      'PATCH /workflow-webhooks/webhook': webhook,
      'PATCH /workflow-webhooks/webhook/settings': webhook,
      'DELETE /workflow-webhooks/webhook': { id: 'webhook' },
      'POST /workflow-webhooks/webhook/rotate': { endpoint: webhook, capability: 'secret' },
      'POST /workflow-webhooks/webhook/listeners': webhook,
      'PATCH /workflow-webhooks/webhook/listeners/listener': webhook,
      'DELETE /workflow-webhooks/webhook/listeners/listener': webhook
    }
    api.reads = []
    const answerTo = (url: string, init: RequestInit = {}) => {
      const path = `${init.method ?? 'GET'} ${new URL(url).pathname.replace('/api/v1', '')}`
      if (path.startsWith('GET ')) api.reads.push({ path, scope: new Headers(init.headers).get('x-rebroid-vm-scope') })
      if (!(path in api.answers)) return Response.json({ message: `No answer for ${path}.` }, { status: 500 })
      if (init.method && init.method !== 'GET' && !path.endsWith('/validate-yaml'))
        api.changes.push({ path, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined })
      const answer = api.answers[path]
      return answer instanceof Response ? answer.clone() : Response.json(answer)
    }
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => Promise.resolve(answerTo(url, init)))
    const { identity } = await completeTestAdministratorSetup()
    api.identity = identity
  })

  afterEach(async () => {
    resetDatabaseForTests()
    clearFeatureManifest()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    await rm(directory, { force: true, recursive: true })
  })

  return api
}
