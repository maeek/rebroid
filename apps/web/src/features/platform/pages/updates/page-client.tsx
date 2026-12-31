'use client'

import type { ReactNode } from 'react'
import { IconCloudSearch, IconExternalLink, IconLoader2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { useImmediateSave } from '@/hooks/use-immediate-save'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { updateScheduledTaskAction } from '@/server/orchestrator/scheduled-tasks/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { releaseStatusPath, useReleaseStatus } from '@/shared/model/platform/release-status'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { RelatedSettingsSection } from '@/shared/ui/platform/related-settings-section'
import { SettingsField, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { ReleaseStatus } from '@/shared/contracts/release-status'

const updateGuideHref = 'https://github.com/maeek/rebroid/blob/main/docs/deployment.md#updates'
/** The version of a build from source. */
const sourceBuild = 'dev'

const ExternalLinkButton = ({ href, label }: { href: string; label: string }) => (
  <Button
    asChild
    variant='outline'
    size='sm'
  >
    <a
      href={href}
      target='_blank'
      rel='noreferrer'
    >
      {label}
      <IconExternalLink
        aria-hidden
        className='size-4'
      />
    </a>
  </Button>
)

const UpdateNotice = ({ latest }: { latest: NonNullable<ReleaseStatus['latest']> }) => {
  const t = useTranslations('platformUpdates.available')
  return (
    <Notice
      tone='info'
      title={t('title', { version: latest.version })}
      description={
        <div className='grid justify-items-start gap-3'>
          <p>{t('description')}</p>
          <div className='flex flex-wrap gap-2'>
            <ExternalLinkButton
              href={latest.url}
              label={t('notes')}
            />
            <ExternalLinkButton
              href={updateGuideHref}
              label={t('guide')}
            />
          </div>
        </div>
      }
    />
  )
}

const NewestRelease = ({ status }: { status: ReleaseStatus }) => {
  const t = useTranslations('platformUpdates.versions')
  const { latest, updateAvailable, currentVersion } = status
  if (!latest) return <span className='text-sm text-foreground-muted'>{t('unknown')}</span>
  return (
    <>
      {currentVersion === sourceBuild ? null : (
        <Badge variant={updateAvailable ? 'info' : 'success'}>{t(updateAvailable ? 'newer' : 'current')}</Badge>
      )}
      <span className='text-sm tabular-nums'>{latest.version}</span>
    </>
  )
}

/** Without a status it is the page while it loads. */
export const UpdatesPageClient = ({ initialStatus }: { initialStatus?: ReleaseStatus }) => {
  const t = useTranslations('platformUpdates')
  const formatters = useFormatters()
  const failureText = useFailureText()
  const { data: status, replaceData } = useReleaseStatus({
    enabled: initialStatus !== undefined,
    initialData: initialStatus
  })
  const { pendingId, savedId, save } = useImmediateSave()
  const { run, pending: checking } = useAction()
  const loading = !status || !initialStatus

  const check = () =>
    run(
      async () => {
        const next = await sendBff<ReleaseStatus>(releaseStatusPath, {}, 'POST')
        await replaceData(next)
        if (next.failed)
          toast({ title: t('versions.checkFailed'), description: t('versions.failed'), variant: 'danger' })
      },
      { failed: t('versions.checkFailed') }
    )

  const setAutomatic = async (enabled: boolean) => {
    if (!status) return
    try {
      await save('automatic', async () => {
        const task = unwrapActionResult(
          await updateScheduledTaskAction({ id: status.automatic.taskId, input: { enabled } })
        )
        await replaceData({
          ...status,
          automatic: { taskId: task.id, enabled: task.enabled, nextRunAt: task.nextRunAt }
        })
      })
    } catch (error) {
      failureText.toast(t('automatic.saveFailed'), error)
    }
  }

  const checkedText = status?.checkedAt
    ? t('versions.checked', { time: formatters.dateTime(status.checkedAt) })
    : t('versions.neverChecked')

  let checkedLine: ReactNode = <Skeleton className='h-4 w-40' />
  if (status)
    checkedLine = status.failed ? (
      <>
        {checkedText} <span className='text-warning'>{t('versions.failed')}</span>
      </>
    ) : (
      checkedText
    )

  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page='/admin/system/updates'
        description={t('page.description')}
      />
      <PageContent>
        {status?.updateAvailable && status.latest ? <UpdateNotice latest={status.latest} /> : null}
        <SettingsSection
          title={t('versions.title')}
          actions={
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={loading || checking}
              onClick={() => void check()}
            >
              {checking ? (
                <IconLoader2 className='size-4 motion-safe:animate-spin' />
              ) : (
                <IconCloudSearch className='size-4' />
              )}
              {t(checking ? 'versions.checking' : 'versions.check')}
            </Button>
          }
        >
          <SettingsItem title={t('versions.installed')}>
            {status ? (
              <span className='text-sm tabular-nums'>
                {status.currentVersion === sourceBuild ? t('versions.sourceBuild') : status.currentVersion}
              </span>
            ) : (
              <Skeleton className='h-5 w-16' />
            )}
          </SettingsItem>
          <SettingsItem
            title={t('versions.newest')}
            description={checkedLine}
          >
            {status ? <NewestRelease status={status} /> : <Skeleton className='h-5 w-16' />}
          </SettingsItem>
        </SettingsSection>
        <SettingsSection title={t('automatic.title')}>
          <SettingsField
            controlId='updates-automatic'
            label={t('automatic.label')}
            description={
              status?.automatic.enabled && status.automatic.nextRunAt
                ? t('automatic.descriptionWithNext', { time: formatters.dateTime(status.automatic.nextRunAt) })
                : t('automatic.description')
            }
          >
            {status ? (
              <MutationSwitch
                feedback='before'
                checked={status.automatic.enabled}
                pending={pendingId === 'automatic'}
                success={savedId === 'automatic'}
                disabled={loading}
                onCheckedChange={enabled => void setAutomatic(enabled)}
              />
            ) : (
              <Skeleton className='h-6 w-10 rounded-full' />
            )}
          </SettingsField>
        </SettingsSection>
        <RelatedSettingsSection
          title={t('related.title')}
          pages={[
            {
              href: pagePath('/admin/system/backups'),
              label: t('related.backups'),
              description: t('related.backupsHelp')
            },
            {
              href: pagePath('/admin/system/maintenance-tasks'),
              label: t('related.tasks'),
              description: t('related.tasksHelp')
            }
          ]}
        />
      </PageContent>
    </StandardPage>
  )
}
