import { IconCalendarStats, IconDotsVertical, IconDownload, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { auditExportLimit } from '@/shared/model/audit-export'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { useActivityController, useActivityData } from '../activity-context'
import styles from '../activity-events.module.css'

export const ActivityEventsRefresh = () => {
  const controller = useActivityController()
  const { application, loading, result } = useActivityData()

  return (
    <PlatformPageRefreshButton
      className={application ? styles.appRefresh : undefined}
      refreshResult={{ version: result, succeeded: !loading }}
      disabled={loading || controller.isNavigating || controller.isPurging || controller.isSavingRetention}
      isRefreshing={controller.isRefreshing}
      onRefresh={controller.refresh}
    />
  )
}

export const ActivityEventsActions = () => {
  const t = useTranslations('settingsActivity.toolbar')
  const { number } = useFormatters()
  const controller = useActivityController()
  const { application, loading, result } = useActivityData()

  const busy = loading || controller.isNavigating || controller.isPurging || controller.isSavingRetention
  const limitedExport = result.total > auditExportLimit
  const iconOnNarrow = application && !limitedExport
  const exportLimit = number(auditExportLimit)
  const exportLabel = limitedExport ? t('exportFirst', { limit: exportLimit }) : t('exportCsv')
  const exportContent = (
    <>
      <IconDownload
        className='size-4'
        aria-hidden
      />
      <span className={iconOnNarrow ? styles.appExportLabel : undefined}>{exportLabel}</span>
    </>
  )
  return (
    <>
      <Button
        aria-label={exportLabel}
        className={cn(iconOnNarrow && styles.appExport)}
        title={t('exportTitle', { limit: exportLimit })}
        variant='secondary'
        asChild={!busy}
        disabled={busy}
      >
        {busy ? exportContent : <a href={controller.exportHref}>{exportContent}</a>}
      </Button>
      {!application ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              disabled={busy}
              variant='secondary'
              size='icon-md'
              aria-label={t('actions')}
            >
              <IconDotsVertical className='size-4' />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end'>
            <DropdownMenuItem onClick={() => controller.setRetentionOpen(true)}>
              <IconCalendarStats className='size-4' />
              {t('retentionSettings')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className='text-danger focus:text-danger'
              onClick={() => controller.setPurgeOpen(true)}
            >
              <IconTrash className='size-4' />
              {t('purgeAll')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </>
  )
}
