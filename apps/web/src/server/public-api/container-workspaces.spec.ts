import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiTokenScopes } from '@/shared/contracts/api-token'
import { previewFeature } from '@/shared/testing/preview-features'
import { definitionFor, features, runId, usePublicMachineApi, workflowId } from '@/test/public-machine-api'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))

const target = { kind: 'container-workspace', id: '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01' } as const
const olderScopes = apiTokenScopes.filter(scope => !scope.startsWith('container-workspaces:'))

const workspace = (id: string, name: string) => ({
  id,
  name,
  color: null,
  ownerUserId: 'admin',
  state: 'running',
  template: { id: 't', name: 'Browser' },
  keepsHome: true,
  cleanRun: false,
  idleLimit: { minutes: null, inheritedMinutes: null, own: false },
  image: { id: 'firefox', name: 'Firefox', digest: 'sha256:1', selkiesVersion: '1', updateAvailable: false },
  files: { uploads: true, downloads: true },
  memoryMb: 2048,
  cpus: 2,
  pull: null,
  problem: null,
  lastViewedAt: null,
  stopsAt: null,
  usedByWorkflow: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
})

describe('workflows on container workspaces through the public API', () => {
  const api = usePublicMachineApi()
  const { send, tokenFor } = api
  const runs = `/workflows/${workflowId}/runs`

  beforeEach(() => {
    api.answers['GET /features'] = {
      ...features,
      features: [...features.features, previewFeature('feature.container-workspaces', 'automations')]
    }
    api.answers[`GET /automations/${workflowId}`] = {
      ...(api.answers[`GET /automations/${workflowId}`] as object),
      definition: definitionFor('container-workspace'),
      machineInputs: [{ key: 'machine', type: 'container-workspace' }]
    }
  })

  it('starts a run with the scope for them, and refuses a token without it', async () => {
    expect(await send(tokenFor(olderScopes), 'POST', runs, { target })).toMatchObject({
      status: 403,
      body: { error: { message: 'This token needs the scope container-workspaces:use.' } }
    })
    expect(api.changes).toEqual([])
    expect(await send(tokenFor(apiTokenScopes), 'POST', runs, { target })).toMatchObject({
      status: 202,
      body: { id: runId }
    })
    expect(api.changes).toEqual([
      {
        path: `POST /automations/${workflowId}/api-runs`,
        body: { target, ownerUserId: 'admin', apiTokenId: expect.any(String) }
      }
    ])
  })

  it('refuses the options of a device', async () => {
    const answer = await send(tokenFor(apiTokenScopes), 'POST', runs, { target, startPolicy: 'start-if-needed' })
    expect(answer.status).toBeGreaterThanOrEqual(400)
    expect(answer.body.error?.message).toBe('Container workspaces take no attachment, startup or profile options.')
    expect(api.changes).toEqual([])
  })

  it('needs the read scope to list them, and names each as a run takes it', async () => {
    api.answers['GET /container-workspaces'] = {
      workspaces: [workspace('7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c02', 'VS Code'), workspace(target.id, 'Firefox')]
    }
    expect((await send(tokenFor(olderScopes), 'GET', '/container-workspaces')).status).toBe(403)
    expect(
      await send(tokenFor(['container-workspaces:read']), 'GET', '/container-workspaces?pageSize=1')
    ).toMatchObject({
      status: 200,
      body: { items: [{ target, name: 'Firefox', state: 'running', template: 'Browser' }], total: 2 }
    })
  })
})
