import { IconCircleCheck, IconCircleDashed, IconLoader2 } from '@tabler/icons-react'
import { ImagePullProgress } from '@/features/applications/viewer/components/image-pull-progress'
import { cn } from '@/lib/utils'
import type { ProvisioningStep } from './provisioning-steps'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

/** The steps a starting device goes through; the live display replaces them once Android is ready. */
export const ProvisioningStepsList = ({ app, steps }: { app: AppDefinition; steps: ProvisioningStep[] }) => (
  <ol
    aria-label='Setup progress'
    className='grid w-full gap-1 rounded-panel border border-surface-border/60 bg-background/60 p-2 text-left backdrop-blur-xs'
  >
    {steps.map(step => (
      <li
        key={step.id}
        aria-current={step.state === 'current' ? 'step' : undefined}
        className={cn(
          'grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-2.5 rounded-control px-2.5 py-2 text-sm leading-5',
          step.state === 'current' && 'bg-primary/10',
          step.state === 'pending' && 'text-foreground-muted'
        )}
      >
        <StepIcon state={step.state} />
        <span className='grid min-w-0 gap-2'>
          <span>
            {step.label}
            {step.state === 'done' ? <span className='sr-only'> (done)</span> : null}
          </span>
          {step.state === 'current' && step.id === 'image' && app.imagePullProgress ? (
            <ImagePullProgress
              statusMessage={app.statusMessage}
              progress={app.imagePullProgress}
            />
          ) : null}
        </span>
      </li>
    ))}
  </ol>
)

const StepIcon = ({ state }: { state: ProvisioningStep['state'] }) => {
  if (state === 'done') {
    return (
      <IconCircleCheck
        aria-hidden='true'
        className='mt-0.5 size-4 text-success'
      />
    )
  }
  if (state === 'current') {
    return (
      <IconLoader2
        aria-hidden='true'
        className='mt-0.5 size-4 text-primary motion-safe:animate-spin'
      />
    )
  }
  return (
    <IconCircleDashed
      aria-hidden='true'
      className='mt-0.5 size-4'
    />
  )
}
