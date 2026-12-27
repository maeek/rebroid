import { workspaceDownloadsFolder } from '@rebroid/core/contracts/container-workspace-values'
import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values'
import { containerWorkspacesBffPath } from '@/shared/model/machines/container-workspace'
import { machineFilesAt } from '@/shared/ui/machine-files/machine-file-source'

/** The files of a workspace. They come through the console and not over the stream, so it needs no open screen. */
export const workspaceFileSource = (workspaceId: string) =>
  machineFilesAt(`${containerWorkspacesBffPath}/${encodeURIComponent(workspaceId)}/files`, {
    queryKey: ['container-files', workspaceId],
    start: workspaceDownloadsFolder,
    maxUploadBytes: machineFileLimits.workspaceUpload
  })
