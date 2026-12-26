import 'server-only'
import { z } from 'zod'
import { parseRouteInput } from '@/server/http/route-input'
import { downloadMachineFile, listMachineFiles, uploadMachineFile } from '../machine-files'
import { encodePathSegment } from '../path-segment'
import { recordRemoteDesktopEvent } from './audit'
import { authorizeRemoteDesktops, remoteDesktopCallerHeaders } from './caller'
import { remoteDesktopsClient as client } from './client'

/** The files behind an open SSH session. Whoever may open the terminal can reach them there too. */
const filesOf = async (idParam: string, sessionIdParam: string) => {
  const { user, caller } = await authorizeRemoteDesktops('open')
  const id = parseRouteInput(z.uuid(), idParam, 'Invalid remote desktop.')
  const sessionId = parseRouteInput(z.uuid(), sessionIdParam, 'Invalid session.')
  return {
    user,
    target: {
      path: `/remote-desktops/${encodePathSegment(id)}/sessions/${encodePathSegment(sessionId)}/files`,
      headers: remoteDesktopCallerHeaders(caller)
    },
    /** Read before a transfer, so that the audit log names it. */
    readDesktop: () => client.get(caller, id)
  }
}

export const listRemoteDesktopFiles = async (id: string, sessionId: string, request: Request) =>
  listMachineFiles((await filesOf(id, sessionId)).target, request)

export const downloadRemoteDesktopFile = async (id: string, sessionId: string, request: Request) => {
  const { user, target, readDesktop } = await filesOf(id, sessionId)
  const desktop = await readDesktop()
  return downloadMachineFile(
    target,
    request,
    path => void recordRemoteDesktopEvent(user, 'download', desktop, { path })
  )
}

export const uploadRemoteDesktopFile = async (id: string, sessionId: string, request: Request) => {
  const { user, target, readDesktop } = await filesOf(id, sessionId)
  const desktop = await readDesktop()
  return uploadMachineFile(target, request, path => void recordRemoteDesktopEvent(user, 'upload', desktop, { path }))
}
