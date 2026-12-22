'use client'

import { useTranslations } from 'next-intl'
import { useShellUser } from '@/shared/model/shell-user-context'
import { pagePath } from '@/shared/navigation/path'

/** Where a page that cannot show anything leads back to: Overview is for administrators, Machines for everyone. */
export const useHomeAction = () => {
  const t = useTranslations('shell.pageStates')
  return useShellUser()?.isPlatformAdmin
    ? { label: t('goToOverview'), href: pagePath('/admin') }
    : { label: t('backToDevices'), href: pagePath('/machines') }
}
