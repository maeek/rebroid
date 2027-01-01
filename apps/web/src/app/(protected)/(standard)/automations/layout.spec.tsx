import { expect, it, vi } from 'vitest'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import AutomationsLayout from './layout'
import type { PermissionId } from '@/shared/permissions/permissions'

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not-found')
  }
}))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))

const open = (...permissions: PermissionId[]) => {
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({
    permissions: Object.fromEntries(permissions.map(id => [id, true]))
  })
  return AutomationsLayout({ children: 'page' })
}

it('lets a person through to the MCP page who can connect assistants and not manage workflows', async () => {
  await expect(open('automations:run', 'api-tokens:manage')).resolves.toBe('page')
  await expect(open('automations:manage')).resolves.toBe('page')
  await expect(open('automations:run')).rejects.toThrow('not-found')
})
