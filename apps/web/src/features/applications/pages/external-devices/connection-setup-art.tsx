import type { ReactNode } from 'react'
import { IconCheck } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import styles from './connection-setup.module.css'

const setupSteps = ['connect', 'verify', 'open'] as const

function ConnectionSetupProgress({ step }: { step?: number }) {
  const t = useTranslations('applications.externalDevices.setup')
  return (
    <ol
      aria-label={t('progressLabel')}
      className={styles.progress}
    >
      {setupSteps.map((label, index) => {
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
              {t(`steps.${label}`)}
              {complete && <span className='sr-only'>{t('stepComplete')}</span>}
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
  const t = useTranslations('applications.externalDevices.setup')
  return (
    <section
      aria-label={t('label')}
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
