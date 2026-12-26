import { getBff } from '@/lib/http/bff'
import { uploadFormDataWithProgress } from '@/lib/http/upload-form-data-with-progress'
import { unwrapActionResult, type ActionResult } from '@/shared/actions/action-result'
import type { MachineFileSource } from './machine-files-panel'
import type { MachineFiles, MachineUpload } from '@rebroid/core/contracts/machine-files'

/** The files of a computer while a session on it is open. */
export type SessionFiles = Omit<MachineFileSource, 'root'> & {
  /** Answers with the name the file got: one that is taken gets a number. */
  upload: (folder: string, file: File) => Promise<MachineUpload>
}

/** As the orchestrator, which takes no file for longer. */
const uploadTimeoutMs = 5 * 60_000

/** `sessionsUrl` is the BFF route that minted the session, and `socketUrl` ends in the id of the session. */
export const sessionFilesOf = (sessionsUrl: string, socketUrl: string): SessionFiles => {
  const id = new URL(socketUrl).pathname.split('/').at(-1) ?? ''
  const root = `${sessionsUrl}/${id}/files`
  const at = (path: string, query: Record<string, string>) => `${root}${path}?${new URLSearchParams(query)}`
  return {
    queryKey: ['session-files', id],
    list: (path, signal) => getBff<MachineFiles>(at('', { path }), signal),
    downloadHref: path => at('/content', { path }),
    upload: async (path, file) => {
      const body = new FormData()
      body.append('file', file)
      const result = await uploadFormDataWithProgress<ActionResult<MachineUpload>>({
        url: at('/upload', { path, name: file.name }),
        body,
        failureMessage: 'The file was not uploaded.',
        timeoutMs: uploadTimeoutMs
      })
      return unwrapActionResult(result)
    }
  }
}
