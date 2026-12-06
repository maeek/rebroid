import type { ReactNode } from 'react'
import { IconCheck } from '@tabler/icons-react'
import { Skeleton } from '@/components/ui/skeleton'
import styles from './connection-setup.module.css'

function ConnectionSetupProgress({ step }: { step?: number }) {
  return (
    <ol
      aria-label='Device setup progress'
      className={styles.progress}
    >
      {['Connect', 'Verify', 'Open live screen'].map((label, index) => {
        const complete = step !== undefined && index + 1 < step
        return (
          <li
            key={label}
            aria-current={index + 1 === step ? 'step' : undefined}
            data-complete={complete}
          >
            <span
              className={styles.number}
              aria-hidden
            >
              {complete ? <IconCheck size={15} /> : index + 1}
            </span>
            <span>
              {label}
              {complete && <span className='sr-only'>, complete</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export function ConnectionSetupStage({ step, children }: { step?: number; children: ReactNode }) {
  return (
    <>
      <ConnectionSetupProgress step={step} />
      <div className={styles.instructions}>{children}</div>
    </>
  )
}

export function ConnectionSetupLoading() {
  return (
    <section
      aria-label='Device connection setup'
      aria-busy='true'
      className={styles.setup}
    >
      <ConnectionSetupStage>
        <div>
          <div className='flex items-start justify-between gap-3'>
            <Skeleton className='h-9 w-3/4 max-w-xs' />
            <Skeleton className='size-9 shrink-0 rounded-full' />
          </div>
          <div className={styles.help}>
            <Skeleton className='h-5 w-full' />
          </div>
        </div>
        <div className={styles.actions}>
          <Skeleton className='w-32' />
        </div>
      </ConnectionSetupStage>
    </section>
  )
}
