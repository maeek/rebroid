import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { saveAccessRulesAction } from '@/server/users/actions/access-rules-actions'
import { actionOk } from '@/shared/actions/action-result'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { ApiAccessPageClient } from './page-client'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/integrations/api-access',
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/users/actions/access-rules-actions', () => ({ saveAccessRulesAction: vi.fn() }))

it('saves the rule of this page alone and leads to those of assistants', async () => {
  vi.mocked(saveAccessRulesAction).mockImplementation(({ dockerContainers = false }) =>
    Promise.resolve(actionOk({ ...defaultAccessRules, dockerContainers }))
  )
  render(<ApiAccessPageClient initialRules={{ dockerContainers: false }} />)
  expect(screen.getByRole('link', { name: 'AI assistants' })).toHaveAttribute('href', '/admin/integrations/assistants')
  fireEvent.click(screen.getByRole('switch', { name: 'Other Docker containers' }))
  fireEvent.click(screen.getByRole('button', { name: /^Save/ }))
  await waitFor(() => expect(saveAccessRulesAction).toHaveBeenCalledWith({ dockerContainers: true }))
  await waitFor(() => expect(screen.queryByText(/unsaved change/i)).toBeNull())
})
