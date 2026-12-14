'use client'

import { useRef, useState } from 'react'
import { IconPlus, IconUpload } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import { sendBff } from '@/lib/http/bff'
import { authPageHref } from '@/shared/model/auth-return-path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { BackupFilesGrid } from './backup-files-grid'
import { ActiveBackupNotice, BackupOutcomeNotice } from './backup-job-notices'
import { CreateBackupDialog, type LoadBackupEstimate } from './create-backup-dialog'
import { recentBackupOutcome } from './model/backup-presentation'
import { consoleRestoreApi } from './model/restore-api'
import { RestoreBackupDialog } from './restore-backup-dialog'
import { RestoreResultNotice } from './restore-result-notice'
import { RestoringScreen } from './restoring-screen'
import { useBackupsController } from './use-backups-controller'
import type { BackupEstimate, BackupsOverview } from '@/shared/contracts/backups'

const loadEstimate: LoadBackupEstimate = (options, signal) =>
  sendBff<BackupEstimate>('/api/bff/backups/estimate', options, 'POST', signal)

/** After the restart every session is gone; sign-in returns here, where the restore result waits. */
const signInAfterRestore = () => window.location.assign(authPageHref('/login', '/platform/backups'))

const description =
  'Back up accounts, devices, workflows and settings to a file on the host. To restore a backup, choose Restore in its row actions.'

export function BackupsPage({ loading = false, ...initial }: BackupsOverview & { loading?: boolean }) {
  const controller = useBackupsController(initial)
  const { activeJob, upload } = controller
  const [createOpen, setCreateOpen] = useState(false)
  const [dismissedJobId, setDismissedJobId] = useState<string | null>(null)
  const [restoreFile, setRestoreFile] = useState<{ fileName: string; passphraseProtected?: boolean } | null>(null)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [loadedAt] = useState(() => Date.now())
  const fileInput = useRef<HTMLInputElement>(null)
  const outcome = recentBackupOutcome(controller.jobs, loadedAt)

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
        inlineActions
        section={{ label: 'Administration' }}
        title='Backups'
        description={description}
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
            <Button
              variant='outline'
              disabled={loading || upload !== null}
              onClick={() => fileInput.current?.click()}
              className='max-sm:size-(--page-header-control-visual-size) max-sm:p-0 max-sm:has-[>svg]:px-0'
            >
              <IconUpload
                aria-hidden='true'
                className='size-4'
              />
              <span className='max-sm:sr-only'>Upload</span>
            </Button>
            <Button
              disabled={loading || activeJob !== null}
              onClick={() => setCreateOpen(true)}
              className='max-sm:size-(--page-header-control-visual-size) max-sm:p-0 max-sm:has-[>svg]:px-0'
            >
              <IconPlus
                aria-hidden='true'
                className='size-4'
              />
              <span className='max-sm:sr-only'>Create backup</span>
            </Button>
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
        {activeJob ? (
          <ActiveBackupNotice
            job={activeJob}
            now={controller.jobsReadAt}
            cancelling={controller.cancelling}
            onCancel={() => void controller.cancelJob(activeJob)}
          />
        ) : null}
        {!activeJob && outcome && outcome.id !== dismissedJobId ? (
          <BackupOutcomeNotice
            job={outcome}
            onDismiss={() => setDismissedJobId(outcome.id)}
          />
        ) : null}
        {upload ? (
          <Notice
            tone='info'
            title={`Uploading ${upload.fileName}`}
            description={`${upload.percent}% sent. Keep this page open until the upload finishes.`}
            actions={
              <Button
                size='sm'
                variant='outline'
                onClick={controller.cancelUpload}
              >
                Cancel upload
              </Button>
            }
          >
            <OperationProgress
              className='mt-1'
              value={upload.percent}
              label='Upload progress'
            />
          </Notice>
        ) : null}
        <BackupFilesGrid
          files={controller.files}
          loading={loading}
          restoreDisabled={activeJob !== null}
          onDelete={controller.deleteFile}
          onDeleteMany={controller.deleteFiles}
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
