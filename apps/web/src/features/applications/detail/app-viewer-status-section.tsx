import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { ImagePullProgress } from '@/features/applications/viewer/components/image-pull-progress'
import { isAppInProgress } from '@/shared/model/applications/app-gallery-status'
import { getAppStatusLabel } from '@/shared/model/applications/app-status-label'
import { useAppStatusLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { ApplicationFailureNotice } from './app-failure-notice'
import { AppStatusNoticeTransition } from './app-status-notice-transition'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

/** An app has failed when its status says so, or when an operation on a running app failed. */
const hasApplicationFailed = (app: Pick<AppDefinition, 'status' | 'lifecycleStage'>) =>
  app.status === 'error' || app.lifecycleStage === 'error'

const ProgressNotice = ({ app }: { app: AppDefinition }) => {
  const statusLabel = useAppStatusLabel()(app.status, app.lifecycleStage)
  const title = app.statusDetail?.title ?? statusLabel
  const description = app.statusDetail?.description ?? app.statusMessage
  return (
    <Notice
      tone='info'
      title={title.charAt(0).toUpperCase() + title.slice(1)}
    >
      {app.imagePullProgress || (description && description !== title) ? (
        <ImagePullProgress
          statusMessage={description ?? title}
          progress={app.imagePullProgress}
        />
      ) : null}
    </Notice>
  )
}

const hasProgressExplanation = (app: AppDefinition) => {
  const statusLabel = getAppStatusLabel(app.status, app.lifecycleStage).toLowerCase()
  return Boolean(
    app.imagePullProgress ||
    [app.statusDetail?.title, app.statusDetail?.description ?? app.statusMessage].some(
      value => value && value.toLowerCase() !== statusLabel
    )
  )
}

export const AppViewerStatusSection = ({
  app,
  canDiagnose = false,
  startBlocked = false
}: {
  app: AppDefinition
  canDiagnose?: boolean
  /** Disables the failure notice's Start app, such as while the configuration page has unsaved edits. */
  startBlocked?: boolean
}) => {
  const t = useTranslations('applications.detail.statusSection')
  const failed = hasApplicationFailed(app)
  const inProgress = !failed && isAppInProgress(app.status, app.lifecycleStage) && hasProgressExplanation(app)
  let tone: 'danger' | 'info' | null = null
  if (failed) tone = 'danger'
  else if (inProgress) tone = 'info'

  return (
    <AppStatusNoticeTransition
      key={app.id}
      tone={tone}
    >
      {tone || app.recreateContainerOnNextStart ? (
        <div className='grid gap-3 pt-6'>
          {failed ? (
            <ApplicationFailureNotice
              app={app}
              canDiagnose={canDiagnose}
              startBlocked={startBlocked}
            />
          ) : null}
          {inProgress ? <ProgressNotice app={app} /> : null}
          {app.recreateContainerOnNextStart ? (
            <Notice
              tone='warning'
              title={t('runtimeUpdateTitle')}
              description={t('runtimeUpdateDescription')}
            />
          ) : null}
        </div>
      ) : null}
    </AppStatusNoticeTransition>
  )
}
