import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values'
import 'server-only'
import { z } from 'zod'
import { parseRouteInput } from '@/server/http/route-input'
import { downloadMachineFile, listMachineFiles, uploadMachineFile } from '../machine-files'
import { encodePathSegment } from '../path-segment'
import { recordWorkspaceEvent } from './audit'
import { authorizeContainerWorkspaces, containerWorkspaceCallerHeaders } from './caller'

/** The home folder of a container. As sending files over its screen, all of this takes the permission to control it. */
const filesOf = async (idParam: string) => {
  const { user, caller } = await authorizeContainerWorkspaces('control')
  const id = parseRouteInput(z.uuid(), idParam, 'Invalid container.')
  return {
    user,
    id,
    target: {
      path: `/container-workspaces/${encodePathSegment(id)}/files`,
      headers: containerWorkspaceCallerHeaders(caller)
    }
  }
}

export const listContainerWorkspaceFiles = async (idParam: string, request: Request) =>
  listMachineFiles((await filesOf(idParam)).target, request)

export const downloadContainerWorkspaceFile = async (idParam: string, request: Request) => {
  const { user, id, target } = await filesOf(idParam)
  return downloadMachineFile(target, request, path => void recordWorkspaceEvent(user, 'download', { id }, { path }))
}

export const uploadContainerWorkspaceFile = async (idParam: string, request: Request) => {
  const { user, id, target } = await filesOf(idParam)
  return uploadMachineFile(
    target,
    request,
    path => void recordWorkspaceEvent(user, 'upload', { id }, { path }),
    machineFileLimits.workspaceUpload
  )
}
