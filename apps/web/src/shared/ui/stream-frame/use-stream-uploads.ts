import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import type { StreamUploadError } from './stream-messages'
import type { ConsoleSession } from '@/shared/ui/console-player/console-session'

/** The files on their way to a workspace. They end with the stream they went over. */
export const useStreamUploads = (session: ConsoleSession | null) => {
  const t = useTranslations('containerScreen.upload')
  /** Counted outside the state too, for several answers between two renders. */
  const left = useRef(0)
  const [pending, setPending] = useState(0)
  const [answered, setAnswered] = useState(0)
  const count = (next: number) => {
    left.current = next
    setPending(next)
  }

  const lost = useEffectEvent(() => {
    if (left.current === 0) return
    toast({ title: t('interrupted', { count: left.current }), variant: 'danger' })
    count(0)
  })
  useEffect(() => () => lost(), [session])

  return {
    pending,
    /** How many the workspace has answered, whatever it said. */
    answered,
    started: (files: number) => count(left.current + files),
    finished: (name: string, error: StreamUploadError) => {
      count(Math.max(left.current - 1, 0))
      setAnswered(previous => previous + 1)
      if (error) toast({ title: t('failed', { name }), description: t(`error.${error}`), variant: 'danger' })
      else toast({ title: t('done', { name }), variant: 'success' })
    }
  }
}
