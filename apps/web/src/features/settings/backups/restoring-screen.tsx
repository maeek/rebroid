'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import { nextRestoreProgress, type RestoreProgress } from './model/restore-progress'
import type { RestoreApi } from './model/restore-api'

const isSettled = (progress: RestoreProgress) => progress.phase === 'back' || progress.phase === 'blocked'

/** Follows a scheduled restore until the console answers again, polling on its own so it survives the restart. */
const useRestoreProgress = (observe: RestoreApi['observe'], intervalMs: number) => {
  const [progress, setProgress] = useState<RestoreProgress>({ phase: 'quiescing' })
  const look = useEffectEvent(observe)
  useEffect(() => {
    const controller = new AbortController()
    let current: RestoreProgress = { phase: 'quiescing' }
    let timer: number | undefined
    const tick = async () => {
      try {
        current = nextRestoreProgress(current, await look(current.phase, controller.signal))
        if (controller.signal.aborted) return
        setProgress(current)
      } catch {
        if (controller.signal.aborted) return
      }
      if (!isSettled(current)) timer = window.setTimeout(() => void tick(), intervalMs)
    }
    void tick()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [intervalMs])
  return progress
}

/**
 * What the console that started a restore shows until Rebroid is back. It replaces the page, because every
 * request fails while Rebroid restarts and every session ends with the restore.
 */
export const RestoringScreen = ({
  observe,
  intervalMs = 3000,
  onBack,
  onBlockedClose,
  blockedCloseLabel
}: {
  observe: RestoreApi['observe']
  intervalMs?: number
  /** Rebroid answers again; send the user to sign in. */
  onBack: () => void
  onBlockedClose: () => void
  blockedCloseLabel?: string
}) => {
  const t = useTranslations('settingsBackups.restoring')
  const progress = useRestoreProgress(observe, intervalMs)
  const back = useEffectEvent(onBack)
  useEffect(() => {
    if (progress.phase === 'back') back()
  }, [progress.phase])

  return (
    <div className='grid w-full max-w-xl gap-6'>
      <div className='grid gap-1'>
        <h1 className='text-2xl font-medium tracking-tight sm:text-3xl'>{t('title')}</h1>
        <p className='text-sm text-foreground-muted'>{t('description')}</p>
      </div>
      {progress.phase === 'blocked' ? (
        <Notice
          tone='danger'
          title={t('stopped')}
          description={t(
            progress.blockedBy.devicesNotRestarted?.length ? 'blockedOthersDescription' : 'blockedDescription',
            {
              reason: progress.blockedBy.name
                ? t('blockedBy', { name: progress.blockedBy.name, message: progress.blockedBy.message })
                : progress.blockedBy.message
            }
          )}
          actions={
            <Button
              size='sm'
              variant='outline'
              onClick={onBlockedClose}
            >
              {blockedCloseLabel ?? t('backToBackups')}
            </Button>
          }
        >
          {progress.blockedBy.devicesNotRestarted?.length ? (
            <>
              <p className='mt-1'>{t('notRestarted')}</p>
              <ul className='mt-1 grid gap-0.5 text-foreground-muted'>
                {progress.blockedBy.devicesNotRestarted.map(device => (
                  <li key={device.deviceId}>
                    {t.rich('deviceMessage', {
                      name: device.name,
                      message: device.message,
                      strong: chunks => <span className='font-medium text-foreground'>{chunks}</span>
                    })}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </Notice>
      ) : (
        <Notice
          tone='info'
          title={progress.phase === 'quiescing' ? t('stoppingDevices') : t('restarting')}
          description={t(`phase.${progress.phase}`)}
        >
          <OperationProgress
            className='mt-1'
            value={null}
            label={t('progress')}
          />
        </Notice>
      )}
    </div>
  )
}
