'use client'

import { useRef, useState } from 'react'
import { IconPlus, IconUpload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import { useAction } from '@/hooks/use-action'
import { sendBff } from '@/lib/http/bff'
import { authPageHref, loginPath } from '@/shared/model/auth-return-path'
import { recentBackupOutcome } from '@/shared/model/backups/backup-presentation'
import { pagePath } from '@/shared/navigation/path'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { BackupFilesGrid } from './backup-files-grid'
import { BackupOutcomeNotice } from './backup-job-notices'
import { CreateBackupDialog, type LoadBackupEstimate } from './create-backup-dialog'
import { DownloadDefinitionsDialog } from './download-definitions-dialog'
import { consoleRestoreApi } from './model/restore-api'
import { RestoreBackupDialog } from './restore-backup-dialog'
import { RestoreResultNotice } from './restore-result-notice'
import { RestoringScreen } from './restoring-screen'
import { useBackupsController } from './use-backups-controller'
import type { BackupEstimate, BackupFile, BackupsOverview } from '@/shared/contracts/backups'

const loadEstimate: LoadBackupEstimate = (options, signal) =>
  sendBff<BackupEstimate>('/api/bff/backups/estimate', options, 'POST', signal)

/** After the restart every session is gone; sign-in returns here, where the restore result waits. */
const signInAfterRestore = () => window.location.assign(authPageHref(loginPath, pagePath('/admin/system/backups')))

export function BackupsPage({ loading = false, ...initial }: BackupsOverview & { loading?: boolean }) {
  const t = useTranslations('settingsBackups.page')
  const controller = useBackupsController(initial)
  const { activeJob, upload } = controller
  const [createOpen, setCreateOpen] = useState(false)
  const [dismissedJobId, setDismissedJobId] = useState<string | null>(null)
  const [restoreFile, setRestoreFile] = useState<{ fileName: string; passphraseProtected?: boolean } | null>(null)
  const [definitionsFile, setDefinitionsFile] = useState<BackupFile | null>(null)
  const { run: runDownload } = useAction()
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [loadedAt] = useState(() => Date.now())
  const fileInput = useRef<HTMLInputElement>(null)
  const outcome = recentBackupOutcome(controller.jobs, loadedAt)
  const visibleOutcome = outcome && outcome.id !== dismissedJobId ? outcome : null
  // The running backup fills its future row; a failed one stays as a row until it is dismissed.
  const jobRows = [activeJob, visibleOutcome?.status === 'failed' ? visibleOutcome : null].filter(job => job !== null)

  const downloadDefinitions = (file: BackupFile) => {
    if (file.manifest?.encrypted) setDefinitionsFile(file)
    else void runDownload(() => controller.downloadDefinitions(file, ''), { failed: t('definitionsFailed') })
  }

  if (restoring)
    return (
      <div className='fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-background p-6'>
        <RestoringScreen
          observe={consoleRestoreApi.observe}
          onBack={signInAfterRestore}
          onBlockedClose={() => {
            setRestoring(false)
            void controller.refresh().catch(() => undefined)
          }}
        />
      </div>
    )

  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page='/admin/system/backups'
        inlineActions
        description={t('description')}
        actions={
          <>
            <input
              ref={fileInput}
              type='file'
              accept='.zip,application/zip'
              className='sr-only'
              tabIndex={-1}
              aria-hidden
              onChange={event => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void controller.uploadFile(file)
              }}
            />
            <PageHeaderActionButton
              variant='outline'
              icon={IconUpload}
              label={t('upload')}
              disabled={loading || upload !== null}
              onClick={() => fileInput.current?.click()}
            />
            <PageHeaderActionButton
              icon={IconPlus}
              label={t('createBackup')}
              disabled={loading || activeJob !== null}
              onClick={() => setCreateOpen(true)}
            />
          </>
        }
      />
      <PageContent>
        {controller.restoreResult ? (
          <RestoreResultNotice
            result={controller.restoreResult}
            dismissing={controller.dismissingRestoreResult}
            onDismiss={() => void controller.dismissRestoreResult()}
          />
        ) : null}
        {!activeJob && visibleOutcome ? (
          <BackupOutcomeNotice
            job={visibleOutcome}
            onDismiss={() => setDismissedJobId(visibleOutcome.id)}
          />
        ) : null}
        {upload ? (
          <Notice
            tone='info'
            title={t('uploadingTitle', { fileName: upload.fileName })}
            description={t('uploadingDescription', { percent: upload.percent })}
            actions={
              <Button
                size='sm'
                variant='outline'
                onClick={controller.cancelUpload}
              >
                {t('cancelUpload')}
              </Button>
            }
          >
            <OperationProgress
              className='mt-1'
              value={upload.percent}
              label={t('uploadProgress')}
            />
          </Notice>
        ) : null}
        <BackupFilesGrid
          files={controller.files}
          jobs={jobRows}
          jobsReadAt={controller.jobsReadAt}
          newFileNames={controller.newFileNames}
          cancelling={controller.cancelling}
          onCancelJob={job => void controller.cancelJob(job)}
          onDismissJob={job => setDismissedJobId(job.id)}
          loading={loading}
          restoreDisabled={activeJob !== null}
          onDelete={controller.deleteFile}
          onDeleteMany={controller.deleteFiles}
          onDownloadDefinitions={downloadDefinitions}
          onRestore={file => {
            setRestoreFile({ fileName: file.fileName, passphraseProtected: file.manifest?.passphraseProtected })
            setRestoreOpen(true)
          }}
        />
      </PageContent>
      <CreateBackupDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        loadEstimate={loadEstimate}
        onCreate={controller.createBackup}
      />
      <DownloadDefinitionsDialog
        file={definitionsFile}
        onOpenChange={open => {
          if (!open) setDefinitionsFile(null)
        }}
        onDownload={controller.downloadDefinitions}
      />
      <RestoreBackupDialog
        open={restoreOpen}
        fileName={restoreFile?.fileName ?? null}
        passphraseProtected={restoreFile?.passphraseProtected}
        api={consoleRestoreApi}
        onOpenChange={setRestoreOpen}
        onRestoreStarted={() => {
          setRestoreOpen(false)
          setRestoring(true)
        }}
      />
    </StandardPage>
  )
}
