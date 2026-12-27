import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values'
import { machineFilesAt, type MachineFileSource } from './machine-file-source'

/** The files of a computer while a session on it is open. A name that is taken gets a number. */
export type SessionFiles = MachineFileSource & Required<Pick<MachineFileSource, 'upload'>>

/** `sessionsUrl` is the BFF route that minted the session, and `socketUrl` ends in the id of the session. */
export const sessionFilesOf = (sessionsUrl: string, socketUrl: string): SessionFiles => {
  const id = new URL(socketUrl).pathname.split('/').at(-1) ?? ''
  return machineFilesAt(`${sessionsUrl}/${id}/files`, {
    queryKey: ['session-files', id],
    maxUploadBytes: machineFileLimits.upload
  })
}
