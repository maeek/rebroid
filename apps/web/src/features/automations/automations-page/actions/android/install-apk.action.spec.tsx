import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { installApkAction } from './install-apk.action'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn().mockResolvedValue([]) }))

const show = (input: Record<string, unknown>) => {
  const patchInput = vi.fn<(patch: Record<string, unknown>) => void>()
  const { Editor } = installApkAction
  render(
    <Editor
      input={input}
      commands={[]}
      uiState={{}}
      patchInput={patchInput}
      replaceInput={vi.fn()}
      patchUiState={vi.fn()}
    />,
    { wrapper: QueryClientWrapper }
  )
  return patchInput
}

// The server takes one of the two and refuses both.
it('names an APK or an app, and never both', () => {
  const patchInput = show({ apkId: 'one' })
  fireEvent.click(screen.getByRole('radio', { name: 'Newest of an app' }))
  expect(patchInput).toHaveBeenLastCalledWith({ apkId: undefined, newestOf: '' })
})

it('shows the app of a step that installs its newest APK', () => {
  const patchInput = show({ newestOf: 'com.example.app' })
  expect(screen.getByRole('combobox', { name: 'App' })).toHaveValue('com.example.app')
  fireEvent.click(screen.getByRole('radio', { name: 'One APK' }))
  expect(patchInput).toHaveBeenLastCalledWith({ newestOf: undefined, apkId: '' })
})
