import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { failureStageLabel, presentApplicationFailure as present } from './application-failure'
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
  it('explains an interrupted start in user terms and offers to start again', () => {
    const presentation = presentApplicationFailure(failure({ code: 'lifecycle_interrupted' }))
    expect(presentation).toEqual({
      title: 'Start was interrupted',
      description: 'Rebroid restarted while this app was starting. Start the app again.',
      actions: ['start']
    })
  })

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

  it('offers the fix rather than a retry when repeating cannot succeed', () => {
    const finished = presentApplicationFailure(failure({ code: 'startup_command_finished', retryable: false }), {
      hasContainerCommand: true
    })
    expect(finished).toMatchObject({ title: 'App stopped right after starting', actions: ['edit_runtime'] })
    expect(finished.description).toContain('Change the runtime arguments')
    expect(presentApplicationFailure(failure({ code: 'container_oom_killed' })).actions).toEqual([
      'start',
      'edit_resources'
    ])
  })

  it('distinguishes a runtime exit from one before Android booted', () => {
    expect(presentApplicationFailure(failure({ code: 'container_exited', operation: 'runtime' })).title).toBe(
      'App stopped unexpectedly'
    )
    expect(presentApplicationFailure(failure({ code: 'container_exited' })).title).toBe('App stopped while starting')
  })

  it('asks for a rebuild when a restored app has no runtime image on this host', () => {
    expect(presentApplicationFailure(failure({ code: 'runtime_image_missing', stage: 'stopped' }))).toEqual({
      title: 'Runtime image needs a rebuild',
      description:
        'This app was restored from a backup, but its runtime image is not on this host. ' +
        'Ask a platform administrator to rebuild it in Images, or choose another image, then start the app.',
      actions: ['start', 'edit_runtime']
    })
  })

  it('still offers recovery when no failure was recorded', () => {
    expect(presentApplicationFailure(null)).toMatchObject({ title: 'App needs attention', actions: ['start'] })
  })

  it('labels stages with the words used elsewhere in the console', () => {
    expect(failureStageLabel(t, 'android_booting')).toBe('Booting Android')
    expect(failureStageLabel(t, 'ready')).toBe('Ready')
  })
})
