'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useValueChange } from '@/hooks/use-value-change'
import type { ServiceContainers } from '@/shared/contracts/diagnostics'

export const useServiceContainerLinks = (pending?: Promise<ServiceContainers | null>) => {
  const [containers, setContainers] = useState<ServiceContainers>()
  const [settled, setSettled] = useState<{ request: Promise<ServiceContainers | null>; failed: boolean }>()
  useValueChange([pending], () => {
    if (!pending) setContainers(undefined)
  })
  useEffect(() => {
    if (!pending) return

    let active = true
    const complete = (result: ServiceContainers | null) => {
      if (!active) return
      if (result) setContainers(result)
      setSettled({ request: pending, failed: result === null })
    }
    void pending.then(complete, () => complete(null))
    return () => {
      active = false
    }
  }, [pending])
  return {
    containers: pending ? containers : undefined,
    loading: Boolean(pending && settled?.request !== pending),
    failed: Boolean(pending && settled?.request === pending && settled.failed)
  }
}

export const ServiceContainerLinksStatus = ({
  containers,
  loading,
  failed,
  refreshing,
  onRetry
}: ReturnType<typeof useServiceContainerLinks> & { refreshing: boolean; onRetry: () => void }) => {
  const t = useTranslations('platformServices.containerLinks')
  if (loading)
    return (
      <p
        role='status'
        className='text-sm text-foreground-muted'
      >
        {t('loading')}
      </p>
    )
  if (!failed) return null

  return (
    <Notice
      tone='warning'
      title={t('failedTitle')}
      description={containers ? t('previousShown') : undefined}
      retry={{ pending: refreshing, onRetry }}
    />
  )
}
