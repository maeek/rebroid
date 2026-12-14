'use client'

import { AppWorkflowRunSummary } from './app-workflow-run-summary'
import type { ApplicationWorkflowRun, ApplicationWorkflowRunRow } from '@/shared/contracts/application-workflow-history'

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 14, 10, 0, 0) + seconds * 1000).toISOString()
const step = (
  stepId: string,
  uses: string,
  status: 'success' | 'failed',
  from: number,
  to: number,
  error?: string
) => ({
  stepId,
  uses,
  status,
  startedAt: at(from),
  completedAt: at(to),
  output: null,
  error: error ?? null
})
const base = {
  automationId: 'workflow',
  automationName: 'Sign-in check',
  automationTriggerId: null,
  ownerUserId: 'owner',
  targetDeviceId: 'preview',
  targetKind: 'managed',
  targetProfileMode: 'persistent',
  targetProfileName: 'default',
  trigger: 'manual',
  createdAt: at(0),
  updatedAt: at(0),
  error: null
} as const

const passed = {
  ...base,
  id: 'run-passed-0000',
  status: 'success',
  startedAt: at(0),
  completedAt: at(2.1),
  stepResults: [
    step('open-app', 'android.launchPackage', 'success', 0, 0.8),
    step('wait-welcome', 'android.waitForText', 'success', 0.8, 1.3),
    step('sign-in', 'android.tapText', 'success', 1.3, 1.5),
    step('email', 'android.typeText', 'success', 1.5, 1.8),
    step('log', 'debug.log', 'success', 1.8, 2.1)
  ]
} as unknown as ApplicationWorkflowRun

const failed = {
  ...base,
  id: 'run-failed-0000',
  status: 'failed',
  startedAt: at(0),
  completedAt: at(11.3),
  stepResults: [
    step('open-app', 'android.launchPackage', 'success', 0, 0.8),
    step('wait-welcome', 'android.waitForText', 'success', 0.8, 1.3),
    step('sign-in', 'android.tapText', 'failed', 1.3, 11.3, 'Text "Sign in" was not found within 10 s.')
  ]
} as unknown as ApplicationWorkflowRun

const recent = (current: ApplicationWorkflowRun): ApplicationWorkflowRunRow[] =>
  Array.from({ length: 10 }, (_, index) => ({
    id: index === 0 ? current.id : `run-${index}`,
    automationId: 'workflow',
    automationName: 'Sign-in check',
    trigger: 'manual',
    status: index === 0 ? current.status : 'success',
    createdAt: at(-index * 3600),
    startedAt: at(-index * 3600),
    completedAt: at(-index * 3600 + 2 + (index % 3) * 0.2)
  }))

/** Fixed passing and failing runs for checking the run summary layout without a device. */
export const AppWorkflowRunSummaryPreview = () => (
  <main className='grid min-h-screen content-start gap-10 bg-background p-8'>
    {[passed, failed].map(run => (
      <section
        key={run.id}
        className='grid max-w-3xl gap-3'
      >
        <h2 className='text-lg font-medium'>{run.automationName}</h2>
        <AppWorkflowRunSummary
          run={run}
          recent={recent(run)}
          canViewFullTrace
          href={id => `?run=${id}`}
          onOpenRun={() => undefined}
        />
      </section>
    ))}
  </main>
)
