import { backupFileSchema, backupLabelOf } from '@rebroid/core/contracts/backup-files'
import { backupEstimateSchema, backupJobSchema } from '@rebroid/core/contracts/backups'
import { z } from 'zod'
import {
  backupFileNameInput,
  backupJobIdInput,
  cancelBackup,
  createBackup,
  createBackupInput,
  deleteBackupFile,
  estimateBackup,
  getBackupJob,
  loadBackupsOverview
} from '@/server/backups/backups-service'
import { parseRouteInput, parseRouteQuery } from '@/server/http/route-input'
import { besidesPlatform, resource } from './operation'
import { backupJob } from './steps/follows'
import type { BackupFile } from '@/shared/contracts/backups'

const manifest = backupFileSchema.shape.manifest.unwrap().shape
const fileView = z.object({
  fileName: z.string(),
  label: z.string().nullable().describe('The label that the backup was made with.'),
  sizeBytes: z.number(),
  createdAt: z.string(),
  rebroidVersion: z.string().nullable().describe('Null when the file cannot be read as a backup.'),
  passphraseProtected: manifest.passphraseProtected.nullable()
})
const jobView = z.object(
  backupJobSchema.pick({
    id: true,
    status: true,
    phase: true,
    bytesWritten: true,
    estimatedBytes: true,
    fileName: true,
    error: true,
    createdAt: true,
    startedAt: true,
    completedAt: true,
    ownerLabel: true
  }).shape
)

const viewOfFile = ({ fileName, sizeBytes, modifiedAt, manifest: made }: BackupFile) => ({
  fileName,
  label: backupLabelOf(fileName),
  sizeBytes,
  createdAt: made?.createdAt ?? modifiedAt,
  rebroidVersion: made?.rebroidVersion ?? null,
  passphraseProtected: made?.passphraseProtected ?? null
})

const listQuery = z.object({
  jobs: z.coerce.number().int().min(0).max(100).default(5).describe('How many of the latest backup jobs to list.')
})
const includeUploads = 'Whether the uploaded APKs and files for image builds go in.'
const estimateQuery = z.object({
  includeUploads: z.stringbool({ truthy: ['true'], falsy: ['false'] }).describe(includeUploads)
})
const jobId = (id: string) => parseRouteInput(backupJobIdInput, id, 'Invalid backup job.')

const platform = resource('platform:read', 'platform:write', besidesPlatform)

const newestFirst = (left: { createdAt: string }, right: { createdAt: string }) =>
  Date.parse(right.createdAt) - Date.parse(left.createdAt)

export const backupOperations = [
  platform.get(
    '/platform/backups',
    'List backups',
    {
      assistant: {
        rule: 'admin.read',
        name: 'backup.list',
        workflow: { lists: { files: 'backup', jobs: 'job' } },
        short: [
          'files.fileName',
          'files.sizeBytes',
          'files.createdAt',
          'files.passphraseProtected',
          'jobs.id',
          'jobs.status',
          'jobs.phase',
          'jobs.error'
        ]
      },
      description:
        'The files and the jobs that made them, each newest first. Backups are downloaded and restored in the console.',
      query: listQuery,
      response: z.object({ files: z.array(fileView), jobs: z.array(jobView) })
    },
    async ({ url }) => {
      const { jobs: shown } = parseRouteQuery(url, listQuery, 'List between 0 and 100 jobs.')
      const { files, jobs } = await loadBackupsOverview()
      return {
        files: files.map(viewOfFile).toSorted(newestFirst),
        jobs: jobs.toSorted(newestFirst).slice(0, shown)
      }
    }
  ),
  platform.get(
    '/platform/backups/estimate',
    'Estimate the size of a backup',
    {
      assistant: {
        rule: 'admin.read',
        name: 'backup.estimate',
        short: ['estimatedBytes', 'freeBytes', 'fits', 'uploads.sizeBytes']
      },
      query: estimateQuery,
      response: z.object(backupEstimateSchema.shape)
    },
    ({ url }) => estimateBackup(parseRouteQuery(url, estimateQuery, 'Set includeUploads to true or false.'))
  ),
  platform.post(
    '/platform/backups',
    'Create a backup',
    {
      assistant: {
        rule: 'admin.backup',
        name: 'backup.create',
        workflow: {
          done: backupJob,
          creates: { output: 'backup', undo: { uses: 'rebroid.backup.delete', field: 'backup', with: {} } }
        },
        description: 'Ask the person whether they want a passphrase and which one'
      },
      description: 'Answers with the job that makes it.',
      body: z.strictObject({
        includeUploads: z.boolean().describe(includeUploads),
        passphrase: createBackupInput.shape.passphrase
          .default('')
          .describe(
            'Encrypts the backup, with 12 characters or more. Nobody can restore the backup without it. Without a passphrase everyone who has the file can read it.'
          ),
        label: createBackupInput.shape.label.describe(
          'Goes into the file name, to find the backups of one job again. Lowercase letters and digits, in parts that start with a letter: nightly or before-update.'
        )
      }),
      response: jobView,
      status: 202
    },
    (_, { includeUploads: uploads, passphrase, label }) =>
      createBackup({ options: { includeUploads: uploads }, passphrase, label })
  ),
  platform.get(
    '/platform/backups/jobs/{id}',
    'Read a backup job',
    {
      assistant: {
        rule: 'admin.read',
        name: 'backup.getJob',
        short: ['status', 'phase', 'bytesWritten', 'estimatedBytes', 'fileName', 'error']
      },
      response: jobView
    },
    ({ params }) => getBackupJob(jobId(params.id))
  ),
  platform.post(
    '/platform/backups/jobs/{id}/cancel',
    'Cancel a backup job',
    { assistant: { rule: 'admin.backup', name: 'backup.cancel' }, response: jobView },
    ({ params }) => cancelBackup(jobId(params.id))
  ),
  platform.delete(
    '/platform/backups/{fileName}',
    'Delete a backup file',
    {
      assistant: { rule: 'admin.deleteBackup', name: 'backup.delete', losesData: true },
      response: z.object({ fileName: z.string() })
    },
    ({ params }) => deleteBackupFile(parseRouteInput(backupFileNameInput, params.fileName, 'Invalid backup file.'))
  )
]
