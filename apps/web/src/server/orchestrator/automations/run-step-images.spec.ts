import { expect, it } from 'vitest'
import { withoutStepImages } from './run-step-images'
import type { AutomationRun } from '@/shared/contracts/automation'

it('drops inline images from step outputs and keeps everything else', () => {
  const step = {
    stepId: 'capture',
    uses: 'android.screenshot',
    status: 'success' as const,
    startedAt: '2026-12-10T10:00:00.000Z',
    completedAt: '2026-12-10T10:00:01.000Z',
    error: null
  }
  const run = {
    id: 'run-1',
    stepResults: [
      {
        ...step,
        output: {
          dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
          mimeType: 'image/png',
          matches: [{ preview: 'data:image/jpeg;base64,/9j/', label: 'OK' }],
          commandOutcome: 'success'
        }
      },
      { ...step, stepId: 'empty', output: null }
    ]
  } as unknown as AutomationRun

  expect(withoutStepImages(run).stepResults).toEqual([
    {
      ...step,
      output: {
        dataUrl: null,
        mimeType: 'image/png',
        matches: [{ preview: null, label: 'OK' }],
        commandOutcome: 'success'
      }
    },
    { ...step, stepId: 'empty', output: null }
  ])
})
