import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import type { ContainerJob } from '../../hooks/container-jobs'

/** How far the host is with replacing the container, on the pages of that container. */
export const ContainerJobNotice = ({ job }: { job: ContainerJob }) => {
  const tUpdate = useTranslations('platform.containers.updates')
  const tEdit = useTranslations('platformContainerEdit.running')
  const texts =
    job.kind === 'edit'
      ? { title: tEdit('title', { phase: job.phase }), description: tEdit('description') }
      : { title: tUpdate('phaseTitle', { phase: job.phase }), description: tUpdate('runningDescription') }
  return (
    <Notice
      tone='info'
      {...texts}
    />
  )
}
