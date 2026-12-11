import 'server-only'
import { openAppQuotaHeaders } from '../applications/open-app-quota'
import { emptyRequest, jsonRequest } from '../request'
import type {
  ExternalDevice,
  ExternalDeviceAvailability,
  ExternalDeviceDesktopMode,
  ExternalDeviceLogcat,
  ExternalDeviceTrustPolicy,
  ExternalDeviceScreenshot,
  ExternalTcpCheck,
  ExternalTcpPolicy,
  ExternalUsbCandidate,
  ExternalVerificationInstructions,
  ExternalViewerDisplay,
  ExternalViewerSession,
  ExternalViewerTarget
} from '@/shared/contracts/external-device'
import type {
  ExternalWirelessPairing,
  ExternalWirelessPairingResult,
  ExternalDeviceVerificationProof
} from '@rebroid/android-application-core/android-device'

interface Actor {
  userId: string
  administrator: boolean
  canEnroll?: boolean
  canUse?: boolean
}
const headersFor = (actor: Actor) => ({
  'x-rebroid-device-user': actor.userId,
  'x-rebroid-device-admin': String(actor.administrator),
  ...(actor.canEnroll && { 'x-rebroid-device-enroll': 'true' }),
  ...(actor.canUse && { 'x-rebroid-device-use': 'true' })
})
const base = '/devices/external'
const path = (id: string) => `${base}/${encodeURIComponent(id)}`
const attachmentPath = (id: string, attachmentId: string) =>
  `${path(id)}/attachments/${encodeURIComponent(attachmentId)}`
// Each owner-only caller verifies the account's use grant before creating these headers.
type Owner = Pick<Actor, 'userId' | 'administrator'>
const ownerHeaders = (owner: Owner) => headersFor({ ...owner, canUse: true })

export const externalDeviceClient = {
  availability: () => emptyRequest<ExternalDeviceAvailability>(`${base}/availability`),
  tcpPolicy: (userId: string) =>
    emptyRequest<ExternalTcpPolicy>(`${base}/tcp-policy`, { headers: headersFor({ userId, administrator: true }) }),
  updateTcpPolicy: (input: ExternalTcpPolicy, userId: string) =>
    jsonRequest<ExternalTcpPolicy>(`${base}/tcp-policy`, 'PUT', input, {
      headers: headersFor({ userId, administrator: true })
    }),
  trustPolicy: (userId: string) =>
    emptyRequest<ExternalDeviceTrustPolicy>(`${base}/trust-policy`, {
      headers: headersFor({ userId, administrator: true })
    }),
  updateTrustPolicy: (input: ExternalDeviceTrustPolicy, userId: string) =>
    jsonRequest<ExternalDeviceTrustPolicy>(`${base}/trust-policy`, 'PUT', input, {
      headers: headersFor({ userId, administrator: true })
    }),
  list: (actor: Actor) => emptyRequest<ExternalDevice[]>(base, { headers: headersFor(actor) }),
  get: (id: string, actor: Actor, signal?: AbortSignal) =>
    emptyRequest<ExternalDevice>(path(id), { headers: headersFor(actor), signal }),
  candidates: (actor: Actor) =>
    emptyRequest<ExternalUsbCandidate[]>(`${base}/usb-candidates`, { headers: headersFor(actor) }),
  pairWireless: (input: ExternalWirelessPairing, actor: Actor) =>
    jsonRequest<ExternalWirelessPairingResult>(`${base}/wireless-pair`, 'POST', input, { headers: headersFor(actor) }),
  checkTcp: (endpoint: string, actor: Actor) =>
    jsonRequest<ExternalTcpCheck>(`${base}/tcp-check`, 'POST', { endpoint }, { headers: headersFor(actor) }),
  register: (input: unknown, actor: Actor) =>
    jsonRequest<ExternalDevice>(base, 'POST', input, { headers: headersFor(actor) }),
  command: (
    id: string,
    action: 'connect' | 'refresh' | 'disconnect',
    actor: Actor,
    quotas?: { maxOpenApps: number | null; maxSessionSeconds: number | null },
    endpoint?: string
  ) =>
    jsonRequest<ExternalDevice>(`${path(id)}/${action}`, 'POST', endpoint ? { endpoint } : {}, {
      headers: {
        ...headersFor(actor),
        ...openAppQuotaHeaders(quotas?.maxOpenApps),
        ...(quotas?.maxSessionSeconds != null && {
          'x-rebroid-max-session-seconds': String(
            Math.min(Math.ceil(quotas.maxSessionSeconds), Number.MAX_SAFE_INTEGER)
          )
        })
      }
    }),
  instructions: (id: string, attemptId: string, actor: Actor) =>
    emptyRequest<ExternalVerificationInstructions>(`${path(id)}/verification?${new URLSearchParams({ attemptId })}`, {
      headers: headersFor(actor)
    }),
  verify: (id: string, attemptId: string, proof: ExternalDeviceVerificationProof, actor: Actor, code?: string) =>
    jsonRequest<ExternalDevice>(
      `${path(id)}/verify`,
      'POST',
      { attemptId, proof, code },
      { headers: headersFor(actor) }
    ),
  remember: (id: string, attachmentId: string, unattendedConnect: boolean, actor: Actor) =>
    jsonRequest<ExternalDevice>(
      `${path(id)}/trust`,
      'POST',
      { attachmentId, ...(unattendedConnect && { unattendedConnect }) },
      { headers: headersFor(actor) }
    ),
  setUnattendedConnect: (id: string, enabled: boolean, actor: Actor) =>
    jsonRequest<ExternalDevice>(`${path(id)}/unattended-connect`, 'PUT', { enabled }, { headers: headersFor(actor) }),
  forgetTrust: (id: string, actor: Actor) =>
    emptyRequest<ExternalDevice>(`${path(id)}/trust`, { method: 'DELETE', headers: headersFor(actor) }),
  forget: (id: string, actor: Actor) =>
    emptyRequest<{ id: string }>(path(id), { method: 'DELETE', headers: headersFor(actor) }),
  attachment: (id: string, attachmentId: string, owner: Owner, signal?: AbortSignal) =>
    emptyRequest<ExternalViewerTarget>(attachmentPath(id, attachmentId), { headers: ownerHeaders(owner), signal }),
  viewer: (id: string, attachmentId: string, owner: Owner, grants: string[], display: ExternalViewerDisplay) =>
    jsonRequest<ExternalViewerSession>(
      `${path(id)}/viewer`,
      'POST',
      { attachmentId, grants, display },
      {
        headers: ownerHeaders(owner)
      }
    ),
  screenshot: (id: string, attachmentId: string, owner: Owner) =>
    emptyRequest<ExternalDeviceScreenshot>(`${attachmentPath(id, attachmentId)}/screenshot`, {
      headers: ownerHeaders(owner)
    }),
  logcat: (id: string, attachmentId: string, owner: Owner) =>
    emptyRequest<ExternalDeviceLogcat>(`${attachmentPath(id, attachmentId)}/logcat`, {
      headers: ownerHeaders(owner)
    }),
  desktopMode: (id: string, attachmentId: string, owner: Owner) =>
    emptyRequest<ExternalDeviceDesktopMode>(`${attachmentPath(id, attachmentId)}/desktop-mode`, {
      headers: ownerHeaders(owner)
    })
}
