import { runtimeFileUploadLimit } from '@rebroid/core/android/redroid-runtime'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { emptyRequest, jsonRequest, OrchestratorRequestError, responseRequest, streamRequest } from '../request'
import { applicationPath } from './application-path'
import {
  applicationLogSchema,
  applicationRuntimeFileDownloadSchema,
  applicationRuntimeFileSchema,
  applicationRuntimeFileUploadSchema,
  applicationScreenshotSchema,
  deleteApplicationRuntimeFileSchema
} from './schemas'
import type {
  CreateApplicationRuntimeDirectoryInput,
  RenameApplicationRuntimeFileInput
} from '@/shared/contracts/application'

export type RuntimeFileActor = { isPlatformAdmin: boolean }

// Outside shared storage, files are read by root at boot. The orchestrator limits non-admins to shared
// storage while devices can reach the host.
const runtimeFileScopeHeaders = ({ isPlatformAdmin }: RuntimeFileActor) => ({
  'x-rebroid-file-scope': isPlatformAdmin ? 'all' : 'shared-storage'
})

const throwRuntimeFileScopeError = (error: unknown): never => {
  if (
    error instanceof OrchestratorRequestError &&
    error.status === 403 &&
    error.details?.code === 'runtime_file_scope'
  ) {
    throw new PublicActionError(
      'Only administrators can change files outside shared storage (/data/media/0) while devices can reach the host.',
      { code: 'forbidden', status: 403 }
    )
  }
  throw error
}

const logSourceSchema = z.enum(['orchestrator', 'container', 'adb'])
export type ApplicationLogSource = z.infer<typeof logSourceSchema>

export const orchestratorAppRuntimeClient = {
  getApplicationLogs(id: string, source: ApplicationLogSource, tail = 300, signal?: AbortSignal) {
    const parsedSource = logSourceSchema.safeParse(source)
    if (!parsedSource.success) {
      throw new PublicActionError('Invalid application log source.', { code: 'validation', status: 400 })
    }
    const query = new URLSearchParams({ tail: String(tail) })
    return emptyRequest(
      `${applicationPath(id)}/runtime/logs/${encodeURIComponent(parsedSource.data)}?${query.toString()}`,
      applicationLogSchema,
      { signal }
    )
  },

  listFiles(id: string, path = '/data', signal?: AbortSignal) {
    const query = new URLSearchParams({ path })
    return emptyRequest(
      `${applicationPath(id)}/runtime/data-files?${query.toString()}`,
      z.array(applicationRuntimeFileSchema),
      { signal }
    )
  },

  previewRuntimeFile(id: string, path: string, signal?: AbortSignal) {
    const query = new URLSearchParams({ path })
    return responseRequest(`${applicationPath(id)}/runtime/data-files/preview?${query.toString()}`, {
      headers: { accept: 'image/webp' },
      signal
    })
  },

  createRuntimeDirectory(id: string, input: CreateApplicationRuntimeDirectoryInput, actor: RuntimeFileActor) {
    return jsonRequest(`${applicationPath(id)}/runtime/data-directories`, 'POST', input, applicationRuntimeFileSchema, {
      headers: runtimeFileScopeHeaders(actor)
    }).catch(throwRuntimeFileScopeError)
  },

  renameRuntimeFile(id: string, input: RenameApplicationRuntimeFileInput, actor: RuntimeFileActor) {
    return jsonRequest(`${applicationPath(id)}/runtime/data-files`, 'PATCH', input, applicationRuntimeFileSchema, {
      headers: runtimeFileScopeHeaders(actor)
    }).catch(throwRuntimeFileScopeError)
  },

  deleteRuntimeFile(id: string, path: string, actor: RuntimeFileActor) {
    const query = new URLSearchParams({ path })
    return emptyRequest(
      `${applicationPath(id)}/runtime/data-files?${query.toString()}`,
      deleteApplicationRuntimeFileSchema,
      {
        method: 'DELETE',
        headers: runtimeFileScopeHeaders(actor)
      }
    ).catch(throwRuntimeFileScopeError)
  },

  downloadRuntimeFile(id: string, path: string, signal?: AbortSignal) {
    const query = new URLSearchParams({ path })
    return emptyRequest(
      `${applicationPath(id)}/runtime/data-files/download?${query.toString()}`,
      applicationRuntimeFileDownloadSchema,
      { signal }
    )
  },

  uploadDataFileStream(
    id: string,
    input: ReadableStream<Uint8Array>,
    path: string,
    contentType: string,
    { actor, overwrite = false, signal }: { actor: RuntimeFileActor; overwrite?: boolean; signal?: AbortSignal }
  ) {
    const query = new URLSearchParams({ path, overwrite: String(overwrite) })
    return streamRequest(
      `${applicationPath(id)}/runtime/data-files?${query.toString()}`,
      'POST',
      input,
      contentType,
      applicationRuntimeFileUploadSchema,
      { signal, headers: runtimeFileScopeHeaders(actor) }
    ).catch((error: unknown) => {
      if (!(error instanceof OrchestratorRequestError)) throw error
      if (error.status === 413) {
        throw new PublicActionError(runtimeFileUploadLimit.message, {
          code: 'validation',
          status: 413
        })
      }
      if (error.status === 409 && error.details?.code === 'runtime_file_exists') {
        throw new PublicActionError('A file with that name already exists.', {
          code: 'runtime_file_exists',
          status: 409
        })
      }
      return throwRuntimeFileScopeError(error)
    })
  },

  captureScreenshot(id: string) {
    return emptyRequest(`${applicationPath(id)}/runtime/screenshot`, applicationScreenshotSchema, { method: 'POST' })
  }
}
