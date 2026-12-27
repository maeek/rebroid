import { getBff } from '@/lib/http/bff'
import { uploadFormDataWithProgress } from '@/lib/http/upload-form-data-with-progress'
import { unwrapActionResult, type ActionResult } from '@/shared/actions/action-result'
import type { MachineFiles, MachineUpload } from '@rebroid/core/contracts/machine-files'

type MachineUploadOptions = {
  signal?: AbortSignal
  /** From 0 to 100. */
  onProgress?: (progress: number) => void
  /** Words for a file that got no answer, or none in time. */
  messages?: { failed: string; timedOut: string }
}

/** Where the files of a machine come from. Paths are below its home folder, and that folder itself is empty. */
export type MachineFileSource = {
  queryKey: readonly string[]
  /** The folder that opens first, or the home folder without one. */
  start?: string
  list: (path: string, signal: AbortSignal) => Promise<MachineFiles>
  /** The address that saves a file. */
  downloadHref: (path: string) => string
  /** Puts a file into a folder and answers with the name it got. Left out for a machine that takes none. */
  upload?: (folder: string, file: File, options?: MachineUploadOptions) => Promise<MachineUpload>
  /** The bytes of the largest file that `upload` takes. */
  maxUploadBytes?: number
}

/** As the orchestrator, which takes no file for longer. */
const uploadTimeoutMs = 5 * 60_000

/** The files behind a BFF route that lists them, with `/content` and `/upload` below it. */
export const machineFilesAt = (
  root: string,
  source: Pick<MachineFileSource, 'maxUploadBytes' | 'queryKey' | 'start'>
) => {
  const at = (path: string, query: Record<string, string>) => `${root}${path}?${new URLSearchParams(query)}`
  return {
    ...source,
    list: (path, signal) => getBff<MachineFiles>(at('', { path }), signal),
    downloadHref: path => at('/content', { path }),
    upload: async (path, file, { signal, onProgress, messages } = {}) => {
      const body = new FormData()
      body.append('file', file)
      const result = await uploadFormDataWithProgress<ActionResult<MachineUpload>>({
        url: at('/upload', { path, name: file.name }),
        body,
        signal,
        onProgress,
        failureMessage: messages?.failed ?? 'The file was not uploaded.',
        timeoutMessage: messages?.timedOut,
        timeoutMs: uploadTimeoutMs
      })
      return unwrapActionResult(result)
    }
  } satisfies MachineFileSource
}
