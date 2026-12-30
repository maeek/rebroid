'use client'

import { IconEraser, type Icon } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useCatalogLabel } from '@/i18n/catalog'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import type { Job } from '@/shared/contracts/jobs'
import type { NavigationIcon } from '@/shared/navigation/area'
import type { Route } from 'next'

/** By kind. Any other job is the run of a maintenance task. */
export const jobIcons: Partial<Record<string, NavigationIcon | Icon>> = {
  backup: resourceIcons.backup,
  check_image_updates: resourceIcons.image,
  container_update: resourceIcons.container,
  docker_clean_up: IconEraser,
  guest_tools_download: resourceIcons.volume,
  image_build: resourceIcons.image,
  image_pull: resourceIcons.image
}

/** Where a person goes on after reading about a job. */
const pages: Record<string, Route> = {
  backup: pagePath('/admin/system/backups'),
  check_image_updates: pagePath('/admin/docker/images'),
  container_update: pagePath('/admin/docker/containers'),
  docker_clean_up: pagePath('/admin/docker/clean-up'),
  guest_tools_download: pagePath('/admin/virtual-machines/storage-pools'),
  image_build: pagePath('/admin/docker/images/build'),
  image_pull: pagePath('/admin/docker/images')
}

export const jobPage = ({ kind, taskName }: Job): Route =>
  pages[kind] ?? (taskName === null ? pagePath('/admin/system/health') : pagePath('/admin/system/maintenance-tasks'))

const auditActions: Record<string, string> = {
  backup: 'backup.created',
  container_update: 'docker.container.update',
  docker_clean_up: 'docker.clean_up',
  guest_tools_download: 'virtual_machine.volume.guest_tools_download',
  image_build: 'docker.image_build.start',
  image_pull: 'docker.image.pull'
}

/** The audit log at the action that started the job. Null for what Rebroid started, which the log does not hold. */
export const jobAuditHref = ({ kind, startedBy, startedAt, taskName }: Job): Route | null => {
  const action = taskName === null ? auditActions[kind] : 'scheduled_task.run'
  if (!startedBy || !action) return null
  const day = startedAt.slice(0, 10)
  return withQuery(pagePath('/admin/security/audit-log'), { actor: startedBy.id, action, from: day, to: day })
}

/** Names a job and says in one line how it goes or what came of it. */
export const useJobText = () => {
  const t = useTranslations('shell.notifications')
  const label = useCatalogLabel()

  const counted = ({ facts }: Job) => {
    if (facts.checked !== undefined)
      return t('job.checked', { available: facts.available ?? 0, failed: facts.failed ?? 0 })
    if (facts.removed !== undefined) return t('job.removed', { removed: facts.removed, kept: facts.kept ?? 0 })
    return null
  }

  const titleOf = ({ kind }: Job) => {
    const key = `jobKind.${kind}` as Parameters<typeof t.has>[0]
    return t.has(key) ? t(key as 'jobKind.backup') : label('maintenanceAction', kind, kind)
  }

  const summaryOf = (job: Job): string => {
    switch (job.state) {
      case 'running':
        return job.latest ?? t('job.starting')
      case 'failed':
        return job.error ?? t('state.failed')
      case 'cancelled':
        return t('state.cancelled')
      default:
        return counted(job) ?? job.latest ?? (job.state === 'partly' ? t('state.partly') : t('state.succeeded'))
    }
  }

  return { titleOf, summaryOf }
}
