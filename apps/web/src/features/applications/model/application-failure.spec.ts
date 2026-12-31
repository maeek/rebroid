import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { presentApplicationFailure as present } from './application-failure'
import type { AndroidApplicationFailure } from '@/shared/contracts/application'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'applications.model.failure' })
const presentApplicationFailure = (
  ...args: Parameters<typeof present> extends [unknown, ...infer Rest] ? Rest : never
) => present(t, ...args)

const failure = (overrides: Partial<AndroidApplicationFailure>): AndroidApplicationFailure => ({
  code: 'unknown',
  operation: 'start',
  stage: 'android_booting',
  retryable: true,
  technical: 'raw engine text',
  exitCode: null,
  occurredAt: '2026-12-10T10:00:00.000Z',
  cause: null,
  ...overrides
})

describe('application failure presentation', () => {
  it('never shows technical text as the headline or description', () => {
    for (const code of [
      'container_command_failed',
      'container_exited',
      'container_oom_killed',
      'container_missing',
      'startup_command_finished',
      'container_engine_unavailable',
      'operation_timed_out',
      'lifecycle_interrupted',
      'cleanup_failed',
      'runtime_image_missing',
      'unknown'
    ] as const) {
      const { title, description } = presentApplicationFailure(failure({ code }))
      expect(title).not.toContain('raw engine text')
      expect(description).not.toContain('raw engine text')
      expect(title).not.toMatch(/\.$/)
    }
  })

  it('distinguishes a runtime exit from one before Android booted', () => {
    expect(presentApplicationFailure(failure({ code: 'container_exited', operation: 'runtime' })).title).toBe(
      'App stopped unexpectedly'
    )
    expect(presentApplicationFailure(failure({ code: 'container_exited' })).title).toBe('App stopped while starting')
  })
})
