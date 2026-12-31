'use client'

import type { ReactNode } from 'react'
import { IconLogout } from '@tabler/icons-react'
import { signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Stepper } from '@/components/ui/stepper'
import { pagePath } from '@/shared/navigation/path'

const steps = ['password', 'backup', 'features', 'settings'] as const
export type SetupStep = (typeof steps)[number]

/** Where the initial administrator is in the first setup. */
export const SetupStepper = ({ current }: { current: SetupStep }) => {
  const t = useTranslations('auth.setupSteps')
  return (
    <Stepper
      label={t('label')}
      position={t('position', { current: steps.indexOf(current) + 1, total: steps.length, name: t(current) })}
      steps={steps.map(id => ({ id, label: t(id) }))}
      current={current}
    />
  )
}

/** The buttons below a step, with Sign out at the end of the row. */
export const SetupStepActions = ({ children, disabled = false }: { children: ReactNode; disabled?: boolean }) => {
  const t = useTranslations('auth.setupSteps')
  return (
    <div className='grid gap-2 @lg/setup:flex @lg/setup:items-center'>
      {children}
      <Button
        type='button'
        size='lg'
        variant='ghost'
        className='@lg/setup:ms-auto'
        disabled={disabled}
        onClick={() => void signOut({ callbackUrl: pagePath('/login'), redirect: true })}
      >
        <IconLogout className='size-4' />
        {t('signOut')}
      </Button>
    </div>
  )
}
