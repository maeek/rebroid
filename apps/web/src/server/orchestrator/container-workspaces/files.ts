import {
  machineFileQuerySchema,
  machineFolderQuerySchema,
  type MachineFiles
} from '@rebroid/core/contracts/machine-files'
import 'server-only'
import { z } from 'zod'
import { fileDownload } from '@/server/http/file-download'
import { parseRouteInput } from '@/server/http/route-input'
import { recordWorkspaceEvent } from './audit'
import { authorizeContainerWorkspaces } from './caller'
import { containerWorkspacesClient as client } from './client'

const pathOf = (request: Request) => ({ path: new URL(request.url).searchParams.get('path') ?? '' })

/** A folder that a container shares. As sending files to one, reading them takes the permission to control its screen. */
export const listContainerWorkspaceFiles = async (idParam: string, request: Request): Promise<MachineFiles> => {
  const { caller } = await authorizeContainerWorkspaces('control')
  const id = parseRouteInput(z.uuid(), idParam, 'Invalid container.')
  const { path } = parseRouteInput(machineFolderQuerySchema, pathOf(request), 'Invalid path.')
  return client.listFiles(caller, id, path, request.signal)
}

/** Sends a file of the shared folder to the browser, which saves it whatever it is. */
export const downloadContainerWorkspaceFile = async (idParam: string, request: Request): Promise<Response> => {
  const { user, caller } = await authorizeContainerWorkspaces('control')
  const id = parseRouteInput(z.uuid(), idParam, 'Invalid container.')
  const { path } = parseRouteInput(machineFileQuerySchema, pathOf(request), 'Invalid path.')
  const file = await client.downloadFile(caller, id, path, request.signal)
  recordWorkspaceEvent(user, 'download', { id }, { path })
  return fileDownload(file, path.split('/').at(-1) ?? '')
}
