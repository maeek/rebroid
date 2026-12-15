'use client'

import { useRef, useState } from 'react'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { getBff, sendBff } from '@/lib/http/bff'
import { activeBackupJob, isActiveBackupJob } from '@/shared/model/backups/backup-presentation'
import { reportBulkResults } from '@/shared/ui/data-grid/run-bulk-action'
import { uploadBackupFile } from './model/upload-backup-file'
import type {
  BackupFile,
  BackupJob,
  BackupsOverview,
  CreateBackupInput,
  RestoreResult
} from '@/shared/contracts/backups'

const jobPath = (id: string) => `/api/bff/backups/jobs/${encodeURIComponent(id)}`

const mergeJob = (jobs: BackupJob[], next: BackupJob) =>
  jobs.some(job => job.id === next.id) ? jobs.map(job => (job.id === next.id ? next : job)) : [next, ...jobs]

export const useBackupsController = (initial: BackupsOverview) => {
  const failureText = useFailureText()
  const [files, setFiles] = useState(initial.files)
  const [jobs, setJobs] = useState(initial.jobs)
  const [restoreResult, setRestoreResult] = useState(initial.restoreResult)
  // When the jobs were last read, for the time left of a running backup.
  const [jobsReadAt, setJobsReadAt] = useState(() => Date.now())
  const [cancelling, setCancelling] = useState(false)
  const [dismissingRestoreResult, setDismissingRestoreResult] = useState(false)
  const [upload, setUpload] = useState<{ fileName: string; percent: number } | null>(null)
  // Files the backups started on this page wrote, marked as new in the list.
  const [newFileNames, setNewFileNames] = useState<ReadonlySet<string>>(() => new Set())
  const uploadAbort = useRef<AbortController | null>(null)
  const activeJob = activeBackupJob(jobs)

  const refresh = async () => {
    const overview = await getBff<BackupsOverview>('/api/bff/backups')
    setFiles(overview.files)
    setJobs(overview.jobs)
    setRestoreResult(overview.restoreResult)
  }

  // Poll the running job. Once it settles, read the files and jobs together, so the job's row turns into its
  // file's row in one step instead of disappearing first.
  useVisibilityAwareInterval({
    enabled: activeJob !== null,
    intervalMs: 2000,
    task: async signal => {
      if (!activeJob) return
      const next = await getBff<BackupJob>(jobPath(activeJob.id), signal)
      if (signal.aborted) return
      setJobsReadAt(Date.now())
      if (isActiveBackupJob(next)) {
        setJobs(current => mergeJob(current, next))
        return
      }
      const { fileName } = next
      if (next.status === 'completed' && fileName) setNewFileNames(current => new Set(current).add(fileName))
      // Settling stops this poll and aborts its signal, so the reload runs without it.
      try {
        await refresh()
      } catch {
        setJobs(current => mergeJob(current, next))
      }
    }
  })

  const createBackup = async (input: CreateBackupInput) => {
    const job = await sendBff<BackupJob>('/api/bff/backups/jobs', input)
    setJobs(current => mergeJob(current, job))
    setJobsReadAt(Date.now())
  }

  const cancelJob = async (job: BackupJob) => {
    if (cancelling) return
    setCancelling(true)
    try {
      const next = await sendBff<BackupJob>(`${jobPath(job.id)}/cancel`, {})
      setJobs(current => mergeJob(current, next))
      toast({ title: 'Backup cancelled', variant: 'success' })
    } catch (error) {
      toast({ title: 'Could not cancel the backup', ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setCancelling(false)
    }
  }

  const removeFile = (file: BackupFile) =>
    sendBff<unknown>(`/api/bff/backups/files/${encodeURIComponent(file.fileName)}`, {}, 'DELETE')

  const deleteFile = async (file: BackupFile) => {
    await removeFile(file)
    setFiles(current => current.filter(item => item.fileName !== file.fileName))
    toast({ title: 'Backup deleted', variant: 'success' })
  }

  /** Deletes several backups, one toast for all, and returns the names it deleted. */
  const deleteFiles = async (selected: BackupFile[]) => {
    const results = await Promise.allSettled(selected.map(removeFile))
    const deleted = reportBulkResults(
      failureText,
      selected.map(file => ({ id: file.fileName })),
      results,
      { successTitle: 'Selected backups deleted', failureTitle: 'Some backups could not be deleted' }
    )
    setFiles(current => current.filter(item => !deleted.has(item.fileName)))
    return deleted
  }

  const uploadFile = async (file: File) => {
    if (uploadAbort.current) return
    const controller = new AbortController()
    uploadAbort.current = controller
    setUpload({ fileName: file.name, percent: 0 })
    try {
      const stored = await uploadBackupFile(file, {
        signal: controller.signal,
        onProgress: percent => setUpload({ fileName: file.name, percent })
      })
      setFiles(current => [stored, ...current.filter(item => item.fileName !== stored.fileName)])
      toast({
        title: 'Backup uploaded',
        description: `${stored.fileName} is in the list. Choose Restore in its row actions to restore it.`,
        variant: 'success'
      })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError'))
        toast({ title: 'Could not upload the backup', ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      uploadAbort.current = null
      setUpload(null)
    }
  }

  const cancelUpload = () => uploadAbort.current?.abort()

  const dismissRestoreResult = async () => {
    if (dismissingRestoreResult) return
    setDismissingRestoreResult(true)
    try {
      setRestoreResult(await sendBff<RestoreResult | null>('/api/bff/backups/restore/result/dismiss', {}))
    } catch (error) {
      toast({ title: 'Could not dismiss the restore result', ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setDismissingRestoreResult(false)
    }
  }

  return {
    files,
    jobs,
    jobsReadAt,
    newFileNames,
    activeJob,
    cancelling,
    upload,
    restoreResult: restoreResult?.dismissedAt ? null : restoreResult,
    dismissingRestoreResult,
    refresh,
    dismissRestoreResult,
    createBackup,
    cancelJob,
    deleteFile,
    deleteFiles,
    uploadFile,
    cancelUpload
  }
}
