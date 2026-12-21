import { beforeEach, expect, it, vi } from 'vitest'
import NewMachinePage from './page'
import type { PermissionMap } from '@/shared/permissions/permissions'

const state = vi.hoisted(() => ({ permissions: {} as PermissionMap, externalOn: true, androidOn: true }))
const redirect = vi.hoisted(() =>
  vi.fn((href: string) => {
    throw new Error(`redirect:${href}`)
  })
)
vi.mock('next/navigation', () => ({ redirect }))
vi.mock('@/server/orchestrator/current-user', () => ({
  getCurrentUserContext: async () => ({ permissions: state.permissions })
}))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: async () => ({}) }))
vi.mock('@/shared/model/features/feature-availability', () => ({
  isFeatureEffective: (_manifest: unknown, key: string) =>
    key === 'feature.android' ? state.androidOn : key === 'feature.external-devices' && state.externalOn
}))
vi.mock('@/features/applications/pages/devices/add-device-chooser', () => ({
  AddDeviceChooser: ({ kinds }: { kinds: string[] }) => ({ kinds })
}))

const run = async (create: boolean, enrol: boolean, externalOn = true, androidOn = true) => {
  state.permissions = { 'applications:create': create, 'devices:enroll-external': enrol }
  state.externalOn = externalOn
  state.androidOn = androidOn
  try {
    return await NewMachinePage()
  } catch (error) {
    return (error as Error).message
  }
}

beforeEach(() => {
  redirect.mockClear()
})

it('shows the chooser with both kinds when the account may create and enrol', async () => {
  expect(await run(true, true)).toMatchObject({ props: { kinds: ['android', 'external'] } })
})

it('goes straight to the only kind', async () => {
  expect(await run(true, false)).toBe('redirect:/machines/new/android')
  expect(await run(false, true)).toBe('redirect:/machines/new/android?kind=external')
  expect(await run(true, true, false)).toBe('redirect:/machines/new/android')
})

it('returns to Machines when no kind is available', async () => {
  expect(await run(false, false)).toBe('redirect:/machines')
  expect(await run(false, true, false)).toBe('redirect:/machines')
})

it('offers no Android device while Android is off', async () => {
  expect(await run(true, false, false, false)).toBe('redirect:/machines')
})
