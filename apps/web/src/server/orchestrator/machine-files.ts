import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values'
import {
  machineFileQuerySchema,
  type MachineFiles,
  machineFilesSchema,
  machineFolderQuerySchema,
  type MachineUpload,
  machineUploadQuerySchema,
  machineUploadSchema
} from '@rebroid/core/contracts/machine-files'
import 'server-only'
import { fileDownload } from '@/server/http/file-download'
import { parseRouteInput } from '@/server/http/route-input'
import { prepareStreamingMultipartUpload } from '@/server/upload-proxy/streaming-upload'
import { emptyRequest, responseRequest, streamRequest } from './request'

/** Covers the whole body of a file, which may be large. A browser that leaves ends it early. */
const downloadTimeoutMs = 60 * 60_000

/** The files of one machine: where the orchestrator has them, and the headers that say who asks. */
export type MachineFilesTarget = { path: string; headers: Record<string, string> }

const queryOf = (request: Request) => new URL(request.url).searchParams
const pathOf = (request: Request) => ({ path: queryOf(request).get('path') ?? '' })

/** A folder that a machine shares. */
export const listMachineFiles = ({ path, headers }: MachineFilesTarget, request: Request): Promise<MachineFiles> => {
  const folder = parseRouteInput(machineFolderQuerySchema, pathOf(request), 'Invalid path.')
  return emptyRequest(`${path}?${new URLSearchParams(folder)}`, machineFilesSchema, {
    headers,
    signal: request.signal
  })
}

/** Sends a file to the browser, which saves it whatever it is. `onDownload` hears of it once it starts. */
export const downloadMachineFile = async (
  { path, headers }: MachineFilesTarget,
  request: Request,
  onDownload: (path: string) => void
): Promise<Response> => {
  const file = parseRouteInput(machineFileQuerySchema, pathOf(request), 'Invalid path.')
  const content = await responseRequest(`${path}/content?${new URLSearchParams(file)}`, {
    headers: { ...headers, accept: 'application/octet-stream' },
    signal: request.signal,
    timeoutMs: downloadTimeoutMs
  })
  onDownload(file.path)
  return fileDownload(content, file.path.split('/').at(-1) ?? '')
}

/** Passes a file of up to `maxBytes` on into a folder. `onUpload` hears of it once it is there. */
export const uploadMachineFile = async (
  { path, headers }: MachineFilesTarget,
  request: Request,
  onUpload: (path: string) => void,
  maxBytes: number = machineFileLimits.upload
): Promise<MachineUpload> => {
  const query = parseRouteInput(
    machineUploadQuerySchema,
    { ...pathOf(request), name: queryOf(request).get('name') ?? '' },
    'Invalid file name.'
  )
  const { body, contentType } = prepareStreamingMultipartUpload(request, {
    maxBytes,
    missingMessage: 'File is required.',
    tooLargeMessage: 'The file is too large.'
  })
  const uploaded = await streamRequest(
    `${path}?${new URLSearchParams(query)}`,
    'POST',
    body,
    contentType,
    machineUploadSchema,
    { headers, signal: request.signal }
  )
  onUpload(query.path ? `${query.path}/${uploaded.name}` : uploaded.name)
  return uploaded
}
