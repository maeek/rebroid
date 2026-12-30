import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { getBff, sendBff } from '@/lib/http/bff'
import { saveOrchestratorUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { terminalBuildStatuses } from '../model/context-selection'
import type { ContainerImageBuildJob } from '@/shared/contracts/platform'

const isLive = (job: ContainerImageBuildJob | null) => job !== null && !terminalBuildStatuses.includes(job.status)

const buildPath = (jobId: string) => `/api/bff/platform/image-builds/${encodeURIComponent(jobId)}`

export const useActiveImageBuild = (initialJob: ContainerImageBuildJob | null) => {
  const t = useTranslations('platformImageBuilder.toasts')
  const [activeJob, setActiveJob] = useState(initialJob)
  const currentJob = useRef(initialJob)
  const { run, pending, pendingKey } = useAction<'start' | 'cancel'>()
  const settingDefault = useAction()
  const jobId = activeJob?.id
  const isRunning = isLive(activeJob)

  const announce = ({ status, targetImage, error }: ContainerImageBuildJob) => {
    if (status === 'succeeded') toast({ title: t('buildSucceeded'), description: targetImage, variant: 'success' })
    else if (status === 'failed')
      toast({ title: t('buildFailed'), description: error ?? targetImage, variant: 'danger' })
    else toast({ title: t('buildCancelled') })
  }

  /** Takes over what the server says about the build that is followed, and says once how it ended. */
  const acceptSnapshot = (expectedId: string, next: ContainerImageBuildJob) => {
    const current = currentJob.current
    if (current?.id !== expectedId || next.id !== expectedId || !isLive(current)) return
    currentJob.current = next
    setActiveJob(next)
    if (!isLive(next)) announce(next)
  }

  useVisibilityAwareInterval({
    enabled: isRunning,
    intervalMs: 5000,
    task: async signal => {
      if (!jobId) return
      const next = await getBff<ContainerImageBuildJob>(buildPath(jobId), signal)
      if (!signal.aborted) acceptSnapshot(jobId, next)
    }
  })

  const isIdle = () => !pending && !isLive(currentJob.current)

  const startBuild = async (request: () => Promise<ContainerImageBuildJob>, successTitle: string) => {
    if (!isIdle()) return
    await run(
      async () => {
        const job = await request()
        currentJob.current = job
        setActiveJob(job)
        toast({ title: successTitle, variant: 'success' })
      },
      { key: 'start', failed: t('startFailed') }
    )
  }

  const cancelBuild = async () => {
    const job = currentJob.current
    if (!job || !isLive(job)) return
    await run(
      async () => {
        const next = await sendBff<ContainerImageBuildJob>(`${buildPath(job.id)}/cancel`, {})
        acceptSnapshot(job.id, next)
      },
      { key: 'cancel', failed: t('cancelFailed') }
    )
  }

  const setAsDefault = async () => {
    if (!activeJob || activeJob.status !== 'succeeded') return
    await settingDefault.run(
      async () => {
        await saveOrchestratorUiSettings({ defaultContainerImage: activeJob.targetImage })
        toast({ title: t('defaultUpdated'), variant: 'success' })
      },
      { failed: t('defaultUpdateFailed') }
    )
  }

  return {
    activeJob,
    isIdle,
    isRunning,
    isStarting: pendingKey === 'start',
    isCancelling: pendingKey === 'cancel',
    isSettingDefault: settingDefault.pending,
    startBuild,
    cancelBuild,
    setAsDefault
  }
}
