'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { StateView, type StateViewAction } from '@/shared/ui/state-view'
import type { Route } from 'next'

export const ViewerSplash = ({
  title,
  description,
  detail,
  appHref,
  retry = false,
  requestId,
  loading = false
}: {
  title: string
  description: string
  detail?: string
  appHref?: Route
  retry?: boolean
  requestId?: string
  loading?: boolean
}) => {
  const t = useTranslations('viewer.page')
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const actions: StateViewAction[] = []
  if (retry) {
    actions.push({
      label: t('tryAgain'),
      variant: 'primary',
      pending,
      pendingLabel: t('retryPending'),
      onClick: () => startTransition(() => router.refresh())
    })
  }
  if (!loading) {
    actions.push(
      appHref ? { label: t('openApp'), href: appHref } : { label: t('backToDevices'), href: pagePath('/machines') }
    )
  }

  return (
    <main className='flex min-h-dvh items-center justify-center bg-background p-6 text-foreground'>
      <StateView
        kind={loading ? 'loading' : 'unavailable'}
        scope='immersive'
        title={title}
        description={description}
        detail={detail}
        requestId={requestId}
        actions={actions}
      />
    </main>
  )
}
