// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { deleteUserGroupsAction } from '@/server/users/actions/bulk-account-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { GroupsSettings } from './groups-settings'
import type { UserGroup } from '@/shared/contracts/auth-user'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/users/actions/bulk-account-actions', () => ({ deleteUserGroupsAction: vi.fn() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/security/groups',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))

const groups: UserGroup[] = [
  {
    id: 'admins',
    name: 'Administrators',
    description: 'Full platform access.',
    permissions: {},
    quotas: {
      maxOpenApps: null,
      maxSessionSeconds: null,
      maxMemoryMb: null,
      maxCpuCpus: null
    },
    createdAt: '2026-07-30T00:00:00.000Z',
    updatedAt: '2026-07-30T00:00:00.000Z'
  },
  {
    id: 'users',
    name: 'Users',
    description: 'Standard app owners with bounded resources.',
    permissions: {},
    quotas: {
      maxOpenApps: 2,
      maxSessionSeconds: 3600,
      maxMemoryMb: 4096,
      maxCpuCpus: 2
    },
    createdAt: '2026-07-30T00:00:00.000Z',
    updatedAt: '2026-07-30T00:00:00.000Z'
  }
]

describe('GroupsSettings', () => {
  it.each([false, true])('renders one Groups heading and keeps its description when loading is %s', loading => {
    render(
      <GroupsSettings
        initialGroups={groups}
        memberCounts={{ users: 4 }}
        loading={loading}
      />
    )

    expect(screen.getAllByRole('heading', { name: /^Groups$/ })).toHaveLength(1)
    expect(screen.getByText(/Groups provide the permissions and limits that members inherit/)).toBeVisible()
    expect(screen.getByRole('region', { name: 'Group list' })).toBeVisible()

    expect(screen.getByRole('heading', { name: 'Groups', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New group' })).toHaveAttribute('href', '/admin/security/groups/new')
    if (!loading) {
      expect(screen.getByText('Administrators')).toBeInTheDocument()
      expect(screen.getByText('Users')).toBeInTheDocument()
      const row = within(screen.getByRole('row', { name: /Standard app owners/ }))
      expect(row.getByText('4')).toBeVisible()
      expect(row.getByText('Nothing granted')).toBeInTheDocument()
    }
  })

  it('deletes selected groups in one request and keeps refused groups', async () => {
    const custom = (id: string, name: string): UserGroup => ({ ...groups[1], id, name, description: '' })
    vi.mocked(deleteUserGroupsAction).mockResolvedValue(
      actionOk([actionOk(custom('ops', 'Operators')), actionError({ message: 'Group not found.', code: 'not_found' })])
    )
    render(
      <GroupsSettings
        initialGroups={[...groups, custom('ops', 'Operators'), custom('qa', 'Testers')]}
        memberCounts={{}}
      />
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all matching rows' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete 2 selected groups?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete groups' }))
    await waitFor(() => expect(screen.queryByText('Operators')).toBeNull())
    expect(deleteUserGroupsAction).toHaveBeenCalledExactlyOnceWith(['ops', 'qa'])
    expect(screen.getByText('Testers')).toBeVisible()
  })
})
