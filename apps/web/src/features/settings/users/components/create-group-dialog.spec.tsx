import type { ReactElement } from 'react'
import { fireEvent, render as renderBare, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { newGroupPermissions } from '@/shared/permissions/access-levels'
import { defaultUserQuota } from '@/shared/permissions/permissions'
import { CreateGroupDialog } from './create-group-dialog'
import type { UserGroup } from '@/shared/contracts/auth-user'

const mocks = vi.hoisted(() => ({
  createUserGroupAction: vi.fn(),
  readUserGroupsAction: vi.fn(),
  toast: vi.fn()
}))

vi.mock('@/server/users/actions/create-user-group-action', () => ({
  createUserGroupAction: mocks.createUserGroupAction
}))

vi.mock('@/server/users/actions/read-user-groups-action', () => ({
  readUserGroupsAction: mocks.readUserGroupsAction
}))
vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast }))
vi.mock('@/shared/model/settings/use-resource-limit-bounds', () => ({
  useResourceLimitBounds: () => ({
    maxMemoryMb: 16384,
    maxCpuCpus: 8,
    hostMemoryBytes: 16 * 1024 ** 3,
    hostCpuCores: 8
  })
}))

const createdGroup: UserGroup = {
  id: 'group-1',
  name: 'Support',
  description: 'Support operators',
  permissions: newGroupPermissions,
  quotas: defaultUserQuota,
  createdAt: '2026-07-29T00:00:00.000Z',
  updatedAt: '2026-07-29T00:00:00.000Z'
}

const render = (dialog: ReactElement) => renderBare(dialog, { wrapper: FeatureFlagsProvider })

const openAndCompleteDetails = () => {
  fireEvent.click(screen.getByRole('button', { name: 'New group' }))
  fireEvent.change(screen.getByLabelText(/Name/), { target: { value: 'Support' } })
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Support operators' } })
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
}

describe('CreateGroupDialog', () => {
  beforeEach(() => {
    mocks.createUserGroupAction.mockReset()
    mocks.toast.mockReset()
  })

  it('preserves drafts across steps, submits once, shows pending feedback, and resets after success', async () => {
    let resolveCreate: ((value: { ok: true; data: UserGroup; requestId: string }) => void) | undefined
    mocks.createUserGroupAction.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveCreate = resolve
        })
    )
    const onCreated = vi.fn()
    render(<CreateGroupDialog onCreated={onCreated} />)

    openAndCompleteDetails()
    expect(screen.getByText('Max Open Apps')).toBeTruthy()
    expect(screen.getByRole('spinbutton', { name: 'Max RAM' })).toHaveAccessibleDescription(/Host total 16 GiB/)
    expect(screen.getByRole('spinbutton', { name: 'Max CPU' })).toHaveAccessibleDescription(/Host total 8 logical CPUs/)
    expect(screen.getByRole('spinbutton', { name: 'Max Open Apps' })).toHaveAccessibleDescription(
      'Maximum running or provisioning apps for the user. apps'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByDisplayValue('Support')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create group' }))

    expect(screen.getByRole('button', { name: 'Creating…' })).toHaveAttribute('aria-busy', 'true')
    expect(mocks.createUserGroupAction).toHaveBeenCalledWith({
      name: 'Support',
      description: 'Support operators',
      quotas: defaultUserQuota,
      permissions: newGroupPermissions
    })

    resolveCreate?.({ ok: true, data: createdGroup, requestId: 'request-1' })
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(createdGroup))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'New group' }))
    expect(screen.getByLabelText(/Name/)).toHaveValue('')
    expect(screen.getByTestId('group-step-1')).toHaveAttribute('aria-current', 'step')
  })

  it('takes over the permissions of another group', async () => {
    const operators = {
      ...createdGroup,
      id: 'operators',
      name: 'Operators',
      permissions: { 'api-tokens:manage': true }
    }
    mocks.readUserGroupsAction.mockResolvedValue({
      ok: true,
      data: [operators, { ...createdGroup, id: 'admins', name: 'Administrators' }],
      requestId: 'request-3'
    })
    mocks.createUserGroupAction.mockResolvedValue({ ok: true, data: createdGroup, requestId: 'request-4' })
    render(<CreateGroupDialog onCreated={vi.fn()} />)
    openAndCompleteDetails()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Copy from a group' }))
    const source = await screen.findByRole('option', { name: /Operators/ })
    expect(screen.queryByRole('option', { name: /Administrators/ })).toBeNull()
    fireEvent.click(source)
    fireEvent.click(screen.getByRole('button', { name: 'Create group' }))
    await waitFor(() =>
      expect(mocks.createUserGroupAction).toHaveBeenCalledWith(
        expect.objectContaining({ permissions: { 'api-tokens:manage': true } })
      )
    )
  })

  it('keeps the draft and final step visible after an error', async () => {
    mocks.createUserGroupAction.mockResolvedValue({
      ok: false,
      requestId: 'request-2',
      error: {
        message: 'Group already exists.',
        code: 'conflict',
        requestId: 'request-2'
      }
    })
    render(<CreateGroupDialog onCreated={vi.fn()} />)

    openAndCompleteDetails()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create group' }))

    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'danger' })))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByTestId('group-step-3')).toHaveAttribute('aria-current', 'step')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByDisplayValue('Support')).toBeTruthy()
  })
})
