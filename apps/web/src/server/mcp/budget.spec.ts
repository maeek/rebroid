import { featureFlagKeys } from '@rebroid/core/capabilities/index'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authenticateApiToken } from '@/server/auth/api-tokens'
import { readPlatformContainers } from '@/server/orchestrator/platform/inventory-reads'
import { writeAccessRules } from '@/server/persistence/access-rules-repository'
import { apiTokenScopes } from '@/shared/contracts/api-token'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { previewFeature } from '@/shared/testing/preview-features'
import { features, machine, usePublicMachineApi } from '@/test/public-machine-api'
import { answerAssistant } from './handler'
import { callTool, instructions, tools } from './tools'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), revalidateTag: vi.fn() }))
vi.mock('next/server', async original => ({ ...(await original<object>()), connection: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/orchestrator/platform/inventory-reads', () => ({ readPlatformContainers: vi.fn() }))

/** About as many characters as a model counts as one token in these answers. */
const tokensOf = (words: string) => words.length / 3.6

/**
 * What an assistant pays for. The definitions of the tools come with every conversation, and every answer stays in it.
 * Before you raise a limit, look for what a model does not need in the common case.
 */
describe('the tokens of an assistant', () => {
  const api = usePublicMachineApi()
  const twenty = Array.from({ length: 20 }, (_, number) => number)

  const call = async (name: string, input: unknown) => {
    const credential = api.tokenFor(apiTokenScopes)
    const request = new Request('https://rebroid.test/api/mcp', { headers: { authorization: `Bearer ${credential}` } })
    const tool = tools.find(one => one.name === name)!
    const { content, isError } = await callTool(
      tool,
      tool.input.parse(input),
      { actor: authenticateApiToken(request, 'machines:control'), credential, signal: request.signal },
      'request'
    )
    const words = content.map(part => (part.type === 'text' ? part.text : '')).join('\n')
    expect(isError, words).toBeUndefined()
    return words
  }

  beforeEach(() => {
    api.answers['GET /features'] = {
      ...features,
      features: featureFlagKeys.map(key => previewFeature(key, 'automations'))
    }
    api.answers['GET /devices/gallery'] = []
    api.answers['GET /container-workspaces'] = { workspaces: [] }
    api.answers['GET /platform/docker/workflow-containers'] = []
    api.answers['GET /automations/runs/busy-machines'] = []
    api.answers['GET /automations/commands'] = Array.from({ length: 60 }, (_, number) => ({
      uses: `android.stepNumber${number}`,
      needs: ['start'],
      label: '',
      description: `Does what a step does, in about as many words as most have (${number}). ${'And what to know before. '.repeat(5)}`,
      requiredPermissions: ['automations:run'],
      administratorOnly: false,
      inputSchema: { type: 'object', properties: { timeoutMs: { type: 'integer', maximum: 60_000 } } },
      outputs: [],
      editor: {}
    }))
    writeAccessRules({
      ...defaultAccessRules,
      assistantRules: Object.fromEntries(
        Object.keys(defaultAccessRules.assistantRules).map(rule => [rule, true])
      ) as typeof defaultAccessRules.assistantRules
    })
  })

  it('are at most 2,500 for the tools and what every assistant is told', async () => {
    const response = await answerAssistant(
      new Request('https://rebroid.test/api/mcp', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${api.tokenFor(apiTokenScopes)}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream'
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
      })
    )
    const body = await response.text()
    const { result } = JSON.parse(body.match(/^data: (.*)$/m)?.[1] ?? body) as { result: { tools: object[] } }
    expect(result.tools).toHaveLength(tools.length)
    // Annotations are for the client and do not reach the model.
    const told = result.tools.map(tool => ({ ...tool, annotations: undefined }))
    expect(tokensOf(JSON.stringify(told))).toBeLessThan(2_500)
    expect(tokensOf(instructions)).toBeLessThan(200)
  })

  it('are under 400 for all areas of actions, and 1,200 for the largest one', async () => {
    const overview = await call('list_actions', {})
    expect(tokensOf(overview)).toBeLessThan(400)
    const areas = Array.from(overview.matchAll(/^(\w+) \(\d+\): (.*)$/gm), ([, area, words]) => ({ area, words }))
    expect(areas.length).toBeGreaterThan(20)
    for (const { area, words } of areas) {
      expect(words, area).not.toBe('undefined')
      expect(tokensOf(await call('list_actions', { area })), area).toBeLessThan(1_200)
    }
  })

  it('are under 1,700 for 60 steps, of which one is described in full when it is asked for', async () => {
    const steps = await call('list_steps', { type: 'virtual-machine' })
    expect(steps).toContain('android.stepNumber59: Does what')
    expect(steps).not.toContain('And what to know')
    expect(tokensOf(steps)).toBeLessThan(1_700)
    const one = await call('list_steps', { type: 'virtual-machine', uses: ['android.stepNumber1'] })
    expect(one).toContain('with: { timeoutMs?: int(..60000) }')
    expect(one).toContain('And what to know')
  })

  it('are under 300 for 20 machines', async () => {
    api.answers['GET /virtual-machines/machines'] = {
      hosts: [],
      machines: twenty.map(number => ({
        ...machine,
        uuid: `a0000000-0000-4000-8000-${String(number).padStart(12, '0')}`,
        name: `web-${number}`,
        state: number % 3 ? 'running' : 'shutoff',
        ownerUserId: api.identity.userId,
        osIcon: number % 2 ? 'debian' : 'fedora'
      }))
    }
    const words = await call('list_machines', {})
    expect(words).toMatch(/^All: type: virtual-machine\nname \| state \| os\nweb-0 \| shutoff \| fedora\n/)
    expect(tokensOf(words)).toBeLessThan(300)
    expect(tokensOf(await call('read', { action: 'vm.list' }))).toBeLessThan(400)
  })

  it('are under 500 for 20 containers', async () => {
    vi.mocked(readPlatformContainers).mockResolvedValue({
      unavailableHosts: [],
      rows: twenty.map(number => ({
        hostId: 'local',
        hostName: 'This server',
        id: String(number).padStart(2, '0').repeat(32),
        shortId: String(number).padStart(12, '0'),
        names: [`shop-api-${number}`],
        image: `ghcr.io/example/shop-api:1.${number}.0`,
        imageId: `sha256:${'a'.repeat(64)}`,
        command: 'node server.js',
        createdAt: '2026-01-01T00:00:00.000Z',
        state: 'running',
        status: `Up ${number} days (healthy)`,
        managed: false,
        orphaned: false,
        applicationId: null,
        component: null,
        labels: { 'com.docker.compose.project': 'shop', 'org.opencontainers.image.title': 'Shop' },
        ports: [{ privatePort: 8080, publicPort: 8000 + number, type: 'tcp', ip: '0.0.0.0' }],
        networks: ['shop_default'],
        update: number % 4 ? 'current' : 'available',
        usage: { cpuPercent: 1.2345, memoryBytes: 123_456_789 }
      }))
    } as unknown as Awaited<ReturnType<typeof readPlatformContainers>>)
    const words = await call('read', { action: 'docker.listContainers' })
    expect(words).toContain('shop-api-19')
    expect(tokensOf(words)).toBeLessThan(500)
  })

  it('are under 1,500 for the newest lines of a log', async () => {
    api.answers['GET /platform/docker/hosts/local/containers/web/logs'] = {
      source: 'container',
      collectedAt: '2026-01-01T00:00:00.000Z',
      entries: Array.from({ length: 1_000 }, (_, number) => ({
        stream: 'stdout',
        timestamp: '2026-01-01T00:00:00.000Z',
        text: `GET /api/orders/${number * 7919} 200 ${number % 97}ms "Mozilla/5.0 (X11; Linux x86_64)"`
      }))
    }
    const words = await call('read', {
      action: 'docker.getContainerLogs',
      params: { hostId: 'local', id: 'web' }
    })
    expect(words).toContain(`/api/orders/${999 * 7919} `)
    expect(tokensOf(words)).toBeLessThan(1_500)
  })
})
