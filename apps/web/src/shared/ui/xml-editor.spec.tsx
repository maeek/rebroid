import { render, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { loadMonaco } from '@/lib/monaco/load-monaco'
import { XmlEditor } from './xml-editor'

const { defineTransparentThemes } = vi.hoisted(() => ({ defineTransparentThemes: vi.fn() }))
vi.mock('@/lib/monaco/load-monaco', () => ({
  loadMonaco: vi.fn(),
  defineTransparentThemes,
  transparentTheme: () => 'rebroid-dark'
}))

const editor = (
  <XmlEditor
    value='<domain/>'
    label='Domain XML'
  />
)

it('leaves Monaco alone when the editor closed before it arrived', async () => {
  const monaco = Promise.withResolvers<Awaited<ReturnType<typeof loadMonaco>>>()
  vi.mocked(loadMonaco).mockReturnValue(monaco.promise)
  const { unmount } = render(editor)
  expect(loadMonaco).toHaveBeenCalledOnce()
  unmount()
  monaco.resolve({} as never)
  await monaco.promise
  await Promise.resolve()
  expect(defineTransparentThemes).not.toHaveBeenCalled()
})

it('defines the themes for an editor that is still open', async () => {
  vi.mocked(loadMonaco).mockResolvedValue({} as never)
  render(editor)
  await waitFor(() => expect(defineTransparentThemes).toHaveBeenCalledOnce())
})
