import {
  remoteDesktopIdentitySchema,
  remoteDesktopSchema,
  remoteDesktopSessionSchema,
  remoteDesktopsSchema
} from '@rebroid/core/contracts/remote-desktops'
import 'server-only'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, requestVoid } from '../request'
import { remoteDesktopCallerHeaders, type RemoteDesktopCaller } from './caller'
import type { CreateRemoteDesktopInput, UpdateRemoteDesktopInput } from '@/shared/contracts/remote-desktops'

const root = '/remote-desktops'
const desktopPath = (id: string) => `${root}/${encodePathSegment(id)}`

/** The remote desktops that accounts save, through the orchestrator. */
export const remoteDesktopsClient = {
  list(caller: RemoteDesktopCaller) {
    return emptyRequest(root, remoteDesktopsSchema, { headers: remoteDesktopCallerHeaders(caller) })
  },

  get(caller: RemoteDesktopCaller, id: string) {
    return emptyRequest(desktopPath(id), remoteDesktopSchema, { headers: remoteDesktopCallerHeaders(caller) })
  },

  create(caller: RemoteDesktopCaller, input: CreateRemoteDesktopInput) {
    return jsonRequest(root, 'POST', input, remoteDesktopSchema, { headers: remoteDesktopCallerHeaders(caller) })
  },

  update(caller: RemoteDesktopCaller, id: string, input: UpdateRemoteDesktopInput) {
    return jsonRequest(desktopPath(id), 'PUT', input, remoteDesktopSchema, {
      headers: remoteDesktopCallerHeaders(caller)
    })
  },

  delete(caller: RemoteDesktopCaller, id: string) {
    return requestVoid(desktopPath(id), { method: 'DELETE', headers: remoteDesktopCallerHeaders(caller) })
  },

  /** Trusts a certificate or host key that the computer offered in the last minutes. */
  trust(caller: RemoteDesktopCaller, id: string, fingerprint: string) {
    return jsonRequest(`${desktopPath(id)}/identity`, 'PUT', { fingerprint }, remoteDesktopIdentitySchema, {
      headers: remoteDesktopCallerHeaders(caller)
    })
  },

  /** A session that opens once. For RDP it has the caller's saved sign-in, unless they want to be asked. */
  createSession(caller: RemoteDesktopCaller, id: string, input: { accountSessionId: string; askSignIn: boolean }) {
    return jsonRequest(`${desktopPath(id)}/sessions`, 'POST', input, remoteDesktopSessionSchema, {
      headers: remoteDesktopCallerHeaders(caller)
    })
  }
}
