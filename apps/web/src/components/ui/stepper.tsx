import { cn } from '@/lib/utils'

/** The steps of one task, with the current one marked for assistive technology. Phones show the current step alone. */
export const Stepper = <Step extends string>({
  label,
  position,
  steps,
  current
}: {
  label: string
  /** The whole state in one sentence, such as "Step 2 of 4: Backup". */
  position: string
  steps: readonly { id: Step; label: string }[]
  current: Step
}) => {
  const index = steps.findIndex(({ id }) => id === current)
  return (
    <nav aria-label={label}>
      <p className='sr-only'>{position}</p>
      <ol
        aria-hidden='true'
        className='flex min-w-0 items-center gap-2 text-xs'
      >
        {steps.map((step, place) => (
          <li
            key={step.id}
            data-step={step.id}
            data-current={step.id === current || undefined}
            className={cn(
              'flex min-w-0 items-center gap-2',
              step.id === current ? 'font-medium text-foreground' : 'text-foreground-muted',
              step.id !== current && 'max-sm:hidden'
            )}
          >
            <span
              className={cn(
                'grid size-5 shrink-0 place-items-center rounded-full border text-[0.6875rem] tabular-nums',
                step.id === current ? 'border-primary bg-primary text-primary-foreground' : 'border-surface-border',
                place < index && 'border-success/40 bg-success/12 text-success'
              )}
            >
              {place + 1}
            </span>
            <span className='truncate'>{step.label}</span>
            {place < steps.length - 1 ? (
              <span
                aria-hidden='true'
                className='h-px w-6 shrink-0 bg-surface-border max-sm:hidden'
              />
            ) : null}
          </li>
        ))}
      </ol>
    </nav>
  )
}
