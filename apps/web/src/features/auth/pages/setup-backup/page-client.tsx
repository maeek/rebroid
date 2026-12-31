'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AuthHeading } from '@/features/auth/components/auth-panel'
import { SetupStepActions, SetupStepper } from '@/features/auth/components/setup-steps'
import { usageSetupPath } from '@/shared/model/auth-return-path'

type SetupBackupPageProps = { loading: true } | { loading?: false; restore: ReactNode }

/** The second step of the first setup: bring back an instance from a backup, or start a new one. */
export const SetupBackupPageClient = (props: SetupBackupPageProps) => {
  const t = useTranslations('auth.setupBackup')
  return (
    <div className='@container/setup grid min-w-0 gap-6 sm:gap-8'>
      <SetupStepper current='backup' />
      <AuthHeading
        title={t('title')}
        description={t('description')}
      />
      {props.loading ? <Skeleton className='h-52 w-full rounded-panel' /> : props.restore}
      <SetupStepActions>
        <Button
          asChild
          size='lg'
        >
          <Link href={usageSetupPath}>{t('skip')}</Link>
        </Button>
      </SetupStepActions>
    </div>
  )
}
