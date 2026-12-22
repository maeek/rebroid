'use client'

import { useTransition, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { pagePath } from '@/shared/navigation/path'

type AvailabilityStatus = 'not_configured' | 'feature_disabled' | 'broker_unavailable'

export function AvailabilityNotice({ status, administrator }: { status: AvailabilityStatus; administrator: boolean }) {
  const t = useTranslations('applications.externalDevices.availability')
  const pageName = useTranslations('shell.navigation.pages')
  const router = useRouter()
  const [checking, startCheck] = useTransition()
  let actions: ReactNode
  if (status === 'feature_disabled' && administrator) {
    actions = (
      <Button
        asChild
        variant='outline'
      >
        <Link href={pagePath('/admin/system/features')}>{pageName('features')}</Link>
      </Button>
    )
  } else if (status === 'broker_unavailable') {
    actions = (
      <MutationButton
        variant='outline'
        pending={checking}
        pendingLabel={t('checking')}
        onClick={() => startCheck(() => router.refresh())}
      >
        {t('checkAgain')}
      </MutationButton>
    )
  }

  return (
    <Notice
      tone={status === 'broker_unavailable' ? 'warning' : 'info'}
      title={t(`${status}.title`)}
      description={administrator ? t(`${status}.detail`) : t('contactAdministrator')}
      actions={actions}
    />
  )
}
