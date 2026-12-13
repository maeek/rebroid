import { backupJobIdInput, getBackupJob } from '@/server/backups/backups-service'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'

export const GET = (_request: Request, context: { params: Promise<{ jobId: string }> }) =>
  runRouteHandler(async () => getBackupJob(parseRouteInput(backupJobIdInput, (await context.params).jobId)))
