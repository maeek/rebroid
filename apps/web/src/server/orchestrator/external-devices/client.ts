import {
  externalDeviceAvailabilitySchema,
  externalDeviceDesktopModeSchema,
  externalDeviceLogcatSchema,
  externalDeviceSchema,
  externalDeviceScreenshotSchema,
  externalDeviceTrustPolicySchema,
  externalTcpCheckSchema,
  externalTcpPolicySchema,
  externalUsbCandidateSchema,
  externalVerificationInstructionsSchema,
  externalViewerSessionSchema,
  externalViewerTargetSchema,
  forgottenExternalDeviceSchema,
  wirelessPairingResultSchema
} from '@rebroid/core/contracts/external-devices'
import { screenPreviewSchema } from '@rebroid/core/contracts/shared-answers'
import { runtimeQuotaHeaderValues } from '@rebroid/core/machines/runtime-quota'
import 'server-only'
import { z } from 'zod'
import { emptyRequest, jsonRequest } from '../request'
import type { ExternalDeviceTrustPolicy, ExternalTcpPolicy } from '@/shared/contracts/external-device'
import type { ExternalDeviceVerificationProof, ExternalWirelessPairing } from '@rebroid/core/android/android-device'
import type { OpenExternalViewer, RegisterExternalDevice } from '@rebroid/core/contracts/external-devices'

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
  availability: () => emptyRequest(`${base}/availability`, externalDeviceAvailabilitySchema),
  tcpPolicy: (userId: string) =>
    emptyRequest(`${base}/tcp-policy`, externalTcpPolicySchema, {
      headers: headersFor({ userId, administrator: true })
    }),
  updateTcpPolicy: (input: ExternalTcpPolicy, userId: string) =>
    jsonRequest(`${base}/tcp-policy`, 'PUT', input, externalTcpPolicySchema, {
      headers: headersFor({ userId, administrator: true })
    }),
  trustPolicy: (userId: string) =>
    emptyRequest(`${base}/trust-policy`, externalDeviceTrustPolicySchema, {
      headers: headersFor({ userId, administrator: true })
    }),
  updateTrustPolicy: (input: ExternalDeviceTrustPolicy, userId: string) =>
    jsonRequest(`${base}/trust-policy`, 'PUT', input, externalDeviceTrustPolicySchema, {
      headers: headersFor({ userId, administrator: true })
    }),
  /** Remembered devices of every account. Administrators only. */
  rememberedDevices: (userId: string) =>
    emptyRequest(`${base}/remembered`, z.array(externalDeviceSchema), {
      headers: headersFor({ userId, administrator: true })
    }),
  /** Forgets the remembered verification of devices of any account and returns the ones it forgot. */
  forgetRememberedDevices: (ids: readonly string[], userId: string) =>
    jsonRequest(`${base}/remembered/forget`, 'POST', { ids }, z.array(externalDeviceSchema), {
      headers: headersFor({ userId, administrator: true })
    }),
  list: (actor: Actor) => emptyRequest(base, z.array(externalDeviceSchema), { headers: headersFor(actor) }),
  get: (id: string, actor: Actor, signal?: AbortSignal) =>
    emptyRequest(path(id), externalDeviceSchema, { headers: headersFor(actor), signal }),
  candidates: (actor: Actor) =>
    emptyRequest(`${base}/usb-candidates`, z.array(externalUsbCandidateSchema), { headers: headersFor(actor) }),
  pairWireless: (input: ExternalWirelessPairing, actor: Actor) =>
    jsonRequest(`${base}/wireless-pair`, 'POST', input, wirelessPairingResultSchema, { headers: headersFor(actor) }),
  checkTcp: (endpoint: string, actor: Actor) =>
    jsonRequest(`${base}/tcp-check`, 'POST', { endpoint }, externalTcpCheckSchema, { headers: headersFor(actor) }),
  register: (input: RegisterExternalDevice, actor: Actor) =>
    jsonRequest(base, 'POST', input, externalDeviceSchema, { headers: headersFor(actor) }),
  command: (
    id: string,
    action: 'connect' | 'refresh' | 'disconnect',
    actor: Actor,
    quotas?: { maxOpenApps: number | null; maxSessionSeconds: number | null },
    endpoint?: string
  ) =>
    jsonRequest(`${path(id)}/${action}`, 'POST', endpoint ? { endpoint } : {}, externalDeviceSchema, {
      headers: {
        ...headersFor(actor),
        ...runtimeQuotaHeaderValues(quotas ?? {})
      }
    }),
  instructions: (id: string, attemptId: string, actor: Actor) =>
    emptyRequest(
      `${path(id)}/verification?${new URLSearchParams({ attemptId })}`,
      externalVerificationInstructionsSchema,
      {
        headers: headersFor(actor)
      }
    ),
  verify: (id: string, attemptId: string, proof: ExternalDeviceVerificationProof, actor: Actor, code?: string) =>
    jsonRequest(`${path(id)}/verify`, 'POST', { attemptId, proof, code }, externalDeviceSchema, {
      headers: headersFor(actor)
    }),
  remember: (id: string, attachmentId: string, unattendedConnect: boolean, actor: Actor) =>
    jsonRequest(
      `${path(id)}/trust`,
      'POST',
      { attachmentId, ...(unattendedConnect && { unattendedConnect }) },
      externalDeviceSchema,
      { headers: headersFor(actor) }
    ),
  setUnattendedConnect: (id: string, enabled: boolean, actor: Actor) =>
    jsonRequest(`${path(id)}/unattended-connect`, 'PUT', { enabled }, externalDeviceSchema, {
      headers: headersFor(actor)
    }),
  forgetTrust: (id: string, actor: Actor) =>
    emptyRequest(`${path(id)}/trust`, externalDeviceSchema, { method: 'DELETE', headers: headersFor(actor) }),
  forget: (id: string, actor: Actor) =>
    emptyRequest(path(id), forgottenExternalDeviceSchema, { method: 'DELETE', headers: headersFor(actor) }),
  attachment: (id: string, attachmentId: string, owner: Owner, signal?: AbortSignal) =>
    emptyRequest(attachmentPath(id, attachmentId), externalViewerTargetSchema, {
      headers: ownerHeaders(owner),
      signal
    }),
  viewer: (id: string, input: OpenExternalViewer, owner: Owner) =>
    jsonRequest(`${path(id)}/viewer`, 'POST', input, externalViewerSessionSchema, {
      headers: ownerHeaders(owner)
    }),
  screenshot: (id: string, attachmentId: string, owner: Owner) =>
    emptyRequest(`${attachmentPath(id, attachmentId)}/screenshot`, externalDeviceScreenshotSchema, {
      headers: ownerHeaders(owner)
    }),
  preview: (id: string, attachmentId: string, owner: Owner) =>
    emptyRequest(`${attachmentPath(id, attachmentId)}/preview`, screenPreviewSchema, {
      headers: ownerHeaders(owner)
    }),
  logcat: (id: string, attachmentId: string, owner: Owner) =>
    emptyRequest(`${attachmentPath(id, attachmentId)}/logcat`, externalDeviceLogcatSchema, {
      headers: ownerHeaders(owner)
    }),
  desktopMode: (id: string, attachmentId: string, owner: Owner) =>
    emptyRequest(`${attachmentPath(id, attachmentId)}/desktop-mode`, externalDeviceDesktopModeSchema, {
      headers: ownerHeaders(owner)
    })
}
