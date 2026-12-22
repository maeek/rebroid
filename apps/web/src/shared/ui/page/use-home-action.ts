'use client'

import { useTranslations } from 'next-intl'
import { useShellUser } from '@/shared/model/shell-user-context'

/** Where a page that cannot show anything leads back to: Overview is for administrators, Machines for everyone. */
export const useHomeAction = () => {
  const t = useTranslations('shell.pageStates')
  return useShellUser()?.isPlatformAdmin
    ? { label: t('goToOverview'), href: '/platform' }
    : { label: t('backToDevices'), href: '/machines' }
}
