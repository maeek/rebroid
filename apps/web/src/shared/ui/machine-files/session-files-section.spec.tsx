import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { SessionFilesSection } from './session-files-section'
import type { SessionFiles } from './session-files'

const files: SessionFiles = {
  queryKey: ['session-files', 'one'],
  list: async () => ({
    entries: [{ name: 'notes.txt', kind: 'file', bytes: 1, modifiedAt: null }],
    truncated: false
  }),
  downloadHref: path => `/content?path=${path}`,
  upload: vi.fn()
}
const onConnect = vi.fn()
const section = (props: Partial<React.ComponentProps<typeof SessionFilesSection>> = {}) => (
  <TooltipProvider>
    <SessionFilesSection
      files={null}
      onConnect={onConnect}
      {...props}
    />
  </TooltipProvider>
)

it('offers to connect while no session is open, and shows the files of one', async () => {
  const { rerender } = render(section(), { wrapper: QueryClientWrapper })
  expect(screen.getByText('No open session')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  expect(onConnect).toHaveBeenCalledOnce()
  rerender(section({ onConnect: undefined }))
  expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
  rerender(section({ files }))
  expect(await screen.findByRole('button', { name: 'notes.txt' })).toBeVisible()
  expect(screen.getByRole('navigation', { name: 'Current folder' })).toHaveTextContent('Home folder')
  expect(screen.queryByText('No open session')).toBeNull()
})
