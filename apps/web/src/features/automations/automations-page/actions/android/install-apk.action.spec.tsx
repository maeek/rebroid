import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { withIntl } from '@/test/intl-provider'
import { defaultStep } from '../../editor/builder-utils'
import { AutomationStepEditor } from '../../steps/editors/automation-step-editor'
import type { AutomationActionStepForm } from '../../editor/step-form'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const shop = { id: 'a0000000-0000-4000-8000-000000000001', originalName: 'shop.apk', packageName: 'com.example.shop' }

const showEditor = (apkId = '') => {
  const initial = defaultStep('android.installApk') as AutomationActionStepForm
  let step = { ...initial, withJson: JSON.stringify({ apkId, timeoutMs: 180_000 }) }
  const Editor = () => {
    const [current, setCurrent] = useState(step)
    return (
      <AutomationStepEditor
        step={current}
        commands={[]}
        stepOptions={[]}
        onChange={next => {
          step = next as typeof step
          setCurrent(step)
        }}
      />
    )
  }
  const Intl = withIntl('en')
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Intl>
        <Editor />
      </Intl>
    </QueryClientProvider>
  )
  return () => JSON.parse(step.withJson) as Record<string, unknown>
}

beforeEach(() => vi.mocked(getBff).mockReset().mockResolvedValue([shop]))

it('chooses an APK of the library by its name', async () => {
  const saved = showEditor()
  await screen.findByText('From your APK library and the shared one.')
  const field = screen.getByRole('combobox', { name: 'APK' })
  fireEvent.click(field)
  fireEvent.click(await screen.findByRole('option', { name: /shop\.apk/ }))
  expect(saved()).toEqual({ apkId: shop.id, timeoutMs: 180_000 })
})

it('says that the APK of a step is gone, and keeps it', async () => {
  const saved = showEditor('b0000000-0000-4000-8000-000000000002')
  expect(await screen.findByText(/no longer in the library/)).toBeInTheDocument()
  expect(saved()).toMatchObject({ apkId: 'b0000000-0000-4000-8000-000000000002' })
})

it('says that the library is empty', async () => {
  vi.mocked(getBff).mockResolvedValue([])
  showEditor()
  expect(await screen.findByText(/The APK library is empty/)).toBeInTheDocument()
})
