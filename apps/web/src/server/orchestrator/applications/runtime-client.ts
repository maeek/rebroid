import { runtimeFileUploadLimit } from '@rebroid/android-application-core/redroid-runtime'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { emptyRequest, jsonRequest, OrchestratorRequestError, responseRequest, streamRequest } from '../request'
import { applicationPath } from './application-path'
import type {
  ApplicationLog,
  ApplicationRuntimeFile,
  ApplicationRuntimeFileDownload,
  ApplicationRuntimeFileUpload,
  ApplicationScreenshot,
  CreateApplicationRuntimeDirectoryInput,
  DeleteApplicationRuntimeFileResult,
  RenameApplicationRuntimeFileInput
} from '@/shared/contracts/application'

export type RuntimeFileActor = { isPlatformAdmin: boolean }

// Outside shared storage, files are read by root at boot. The orchestrator limits non-admins to shared
// storage while devices run privileged.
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
      'Only administrators can change files outside shared storage (/data/media/0) while devices run privileged.',
      { code: 'forbidden', status: 403 }
    )
  }
  throw error
}

const logSourceSchema = z.enum(['orchestrator', 'container', 'adb'])
export type ApplicationLogSource = z.infer<typeof logSourceSchema>

export const orchestratorAppRuntimeClient = {
  getApplicationLogs(id: string, source: ApplicationLogSource, tail = 300) {
    const parsedSource = logSourceSchema.safeParse(source)
    if (!parsedSource.success) {
      throw new PublicActionError('Invalid application log source.', { code: 'validation', status: 400 })
    }
    const query = new URLSearchParams({ tail: String(tail) })
    return emptyRequest<ApplicationLog>(
      `${applicationPath(id)}/runtime/logs/${encodeURIComponent(parsedSource.data)}?${query.toString()}`
    )
  },

  listFiles(id: string, path = '/data', signal?: AbortSignal) {
    const query = new URLSearchParams({ path })
    return emptyRequest<ApplicationRuntimeFile[]>(`${applicationPath(id)}/runtime/data-files?${query.toString()}`, {
      signal
    })
  },

  previewRuntimeFile(id: string, path: string, signal?: AbortSignal) {
    const query = new URLSearchParams({ path })
    return responseRequest(`${applicationPath(id)}/runtime/data-files/preview?${query.toString()}`, {
      headers: { accept: 'image/webp' },
      signal
    })
  },

  createRuntimeDirectory(id: string, input: CreateApplicationRuntimeDirectoryInput, actor: RuntimeFileActor) {
    return jsonRequest<ApplicationRuntimeFile>(`${applicationPath(id)}/runtime/data-directories`, 'POST', input, {
      headers: runtimeFileScopeHeaders(actor)
    }).catch(throwRuntimeFileScopeError)
  },

  renameRuntimeFile(id: string, input: RenameApplicationRuntimeFileInput, actor: RuntimeFileActor) {
    return jsonRequest<ApplicationRuntimeFile>(`${applicationPath(id)}/runtime/data-files`, 'PATCH', input, {
      headers: runtimeFileScopeHeaders(actor)
    }).catch(throwRuntimeFileScopeError)
  },

  deleteRuntimeFile(id: string, path: string, actor: RuntimeFileActor) {
    const query = new URLSearchParams({ path })
    return emptyRequest<DeleteApplicationRuntimeFileResult>(
      `${applicationPath(id)}/runtime/data-files?${query.toString()}`,
      {
        method: 'DELETE',
        headers: runtimeFileScopeHeaders(actor)
      }
    ).catch(throwRuntimeFileScopeError)
  },

  downloadRuntimeFile(id: string, path: string, signal?: AbortSignal) {
    const query = new URLSearchParams({ path })
    return emptyRequest<ApplicationRuntimeFileDownload>(
      `${applicationPath(id)}/runtime/data-files/download?${query.toString()}`,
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
    return streamRequest<ApplicationRuntimeFileUpload>(
      `${applicationPath(id)}/runtime/data-files?${query.toString()}`,
      'POST',
      input,
      contentType,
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
    return emptyRequest<ApplicationScreenshot>(`${applicationPath(id)}/runtime/screenshot`, { method: 'POST' })
  }
}
