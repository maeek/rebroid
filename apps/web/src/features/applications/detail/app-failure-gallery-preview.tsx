'use client'

import { IconPlayerPlay } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { toastFailure } from '@/hooks/use-toast'
import { ActionResultError } from '@/shared/actions/action-result'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ApplicationFailureNoticeView } from './app-failure-notice'
import type { AndroidApplicationFailure, ApplicationFailureCode } from '@/shared/contracts/application'

const occurredAt = '2026-12-10T09:41:07.000Z'

const failure = (
  code: ApplicationFailureCode,
  overrides: Partial<AndroidApplicationFailure> = {}
): AndroidApplicationFailure => ({
  code,
  operation: 'start',
  stage: 'android_booting',
  retryable: code !== 'container_command_failed' && code !== 'startup_command_finished',
  technical: 'Managed container exited with exit code 137 before Android finished booting.',
  exitCode: null,
  occurredAt,
  cause: null,
  ...overrides
})

const samples: Array<{ label: string; failure: AndroidApplicationFailure | null; containerArgs?: string }> = [
  {
    label: 'Interrupted start, earlier failure kept',
    failure: failure('lifecycle_interrupted', {
      technical: 'Persisted start job did not match application state after a restart.',
      cause: { code: 'container_oom_killed', operation: 'runtime', technical: null, occurredAt }
    })
  },
  { label: 'Out of memory', failure: failure('container_oom_killed', { operation: 'runtime', exitCode: 137 }) },
  { label: 'Image default command finished', failure: failure('startup_command_finished', { exitCode: 0 }) },
  {
    label: 'Configured command finished',
    failure: failure('startup_command_finished', { exitCode: 0 }),
    containerArgs: 'echo ready'
  },
  { label: 'Container missing', failure: failure('container_missing') },
  { label: 'Exited while running', failure: failure('container_exited', { operation: 'runtime', exitCode: 1 }) },
  { label: 'Exited while starting', failure: failure('container_exited', { exitCode: 1 }) },
  {
    label: 'Setup command failed',
    failure: failure('container_command_failed', { operation: 'provision', exitCode: 2 })
  },
  {
    label: 'Container engine unavailable',
    failure: failure('container_engine_unavailable', { stage: 'image_checking' })
  },
  { label: 'Timed out', failure: failure('operation_timed_out') },
  {
    label: 'Runtime image missing after a restore',
    failure: failure('runtime_image_missing', {
      stage: 'stopped',
      technical: 'Image rebroid/redroid:14.0.0-gapps is not on this host after a restore.'
    })
  },
  { label: 'Stop cleanup failed', failure: failure('cleanup_failed', { operation: 'stop', stage: 'stopping' }) },
  { label: 'APK install failed', failure: failure('unknown', { operation: 'install_apk', stage: 'apk_installing' }) },
  { label: 'Without diagnose access', failure: failure('unknown', { technical: null }) },
  { label: 'No recorded cause', failure: null }
]

const startAction = (
  <Button
    size='sm'
    type='button'
  >
    <IconPlayerPlay
      aria-hidden
      className='size-4'
    />
    Start app
  </Button>
)

/** Every application failure and a failure toast, for reviewing copy and layout together. */
export const AppFailureGalleryPreview = () => (
  <StandardPage>
    <PageHeader
      title='Failure gallery'
      section={{ label: 'Preview' }}
    />
    <PageContent className='grid gap-6'>
      <Button
        className='w-fit'
        variant='outline'
        onClick={() =>
          toastFailure(
            'Could not stop app',
            new ActionResultError({
              code: 'conflict',
              message: 'This app is being removed, so it cannot be stopped.',
              requestId: 'preview-request'
            })
          )
        }
      >
        Show a failure toast
      </Button>
      {samples.map(sample => (
        <section
          key={sample.label}
          className='grid gap-2'
        >
          <h2 className='text-xs font-medium text-foreground-muted'>{sample.label}</h2>
          <ApplicationFailureNoticeView
            app={{ id: 'preview-app', failure: sample.failure, containerArgs: sample.containerArgs ?? null }}
            canDiagnose={sample.failure?.technical !== null}
            startAction={startAction}
          />
        </section>
      ))}
    </PageContent>
  </StandardPage>
)
