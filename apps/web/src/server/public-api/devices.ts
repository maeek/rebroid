import {
  externalDeviceTransports,
  externalDeviceVerificationProofs,
  isExternalAdbTcpEndpoint
} from '@rebroid/core/android/android-device'
import { z } from 'zod'
import { parseRouteQuery } from '@/server/http/route-input'
import { createTransfer, transferAddress } from '@/server/mcp/transfers'
import { loadApkLibrary, mutateApkLibrary, readSelectableApks } from '@/server/orchestrator/applications/apk-library'
import { uploadApkWithToken } from '@/server/orchestrator/applications/apk-upload'
import {
  loadExternalDeviceInventory,
  registerExternalDevice,
  operateExternalDevice,
  listExternalUsbCandidates,
  checkExternalTcpEndpoint,
  pairExternalWirelessDevice
} from '@/server/orchestrator/external-devices/operations'
import { requireFeature } from '@/server/orchestrator/features'
import { assertScopesBesides } from './assistant-rule'
import { hasText, searchFilter } from './list-page'
import { resource } from './operation'

const name = z.string().trim().min(2).max(100)
const register = z.discriminatedUnion('transport', [
  z.strictObject({ name, transport: z.literal('usb'), candidateId: z.uuid() }),
  z.strictObject({ name, transport: z.literal('tcp'), endpoint: z.string().max(80) })
])
const attemptId = z.uuid().describe('`connection.attemptId` of the phone.')
const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('connect'),
    endpoint: z
      .string()
      .max(80)
      .optional()
      .describe('A new address and port, which Android changes when wireless debugging restarts.')
  }),
  z.strictObject({ action: z.enum(['disconnect', 'refresh', 'forget', 'forget-trust']) }),
  z.strictObject({
    action: z.literal('verify'),
    attemptId,
    proof: z
      .enum(externalDeviceVerificationProofs)
      .describe(
        '`phone_code` shows a code in a notification, for a phone on the network. `physical` is for USB, `android_prompt` for a phone that asked during this connection whether to allow debugging, and `challenge` for the file that the instructions name.'
      )
  }),
  z.strictObject({
    action: z.literal('enter-code'),
    attemptId,
    code: z
      .string()
      .regex(/^[0-9]{6}$/)
      .describe('The six digits that the person reads on the phone.')
  }),
  z.strictObject({ action: z.literal('instructions'), attemptId }),
  z.strictObject({
    action: z.literal('remember'),
    attachmentId: z.uuid().describe('`connection.attachmentId` of the phone, which has to be ready.'),
    unattendedConnect: z.boolean().optional().describe('Also lets workflows connect the phone by themselves.')
  }),
  z.strictObject({ action: z.literal('unattended-connect'), enabled: z.boolean() })
])
/** Afterwards the phone connects without a person, which no token of v1.0.0 could choose. */
const trustsForGood = (body: z.output<typeof command>) =>
  body.action === 'remember' || (body.action === 'unattended-connect' && body.enabled)
/** What the console calls it. A code is a proof there. */
const consoleCommand = (body: z.output<typeof command>) => {
  if (body.action !== 'enter-code') return body
  return { action: 'verify', attemptId: body.attemptId, proof: 'phone_code', code: body.code }
}
const device = z.object({
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string(),
  kind: z.literal('external'),
  transport: z.enum(externalDeviceTransports),
  createdAt: z.string(),
  connection: z.object({
    state: z.string(),
    failure: z.string().nullable(),
    attemptId: z.string().nullable(),
    attachmentId: z.string().nullable(),
    observedAt: z.string().nullable(),
    profile: z
      .object({ manufacturer: z.string(), model: z.string(), androidRelease: z.string(), sdk: z.string() })
      .optional(),
    displaySize: z.object({ width: z.number(), height: z.number() }).optional()
  }),
  remembered: z.boolean().describe('Connecting skips the verification by a person.'),
  rememberedUntil: z.string().nullable().describe('Null while it is remembered for good, and when it is not.'),
  unattendedConnect: z.boolean().describe('Workflows can connect it by themselves.')
})
const verification = z.object({
  androidPromptObserved: z.boolean(),
  challenge: z.string().nullable(),
  fingerprint: z.string().nullable()
})
const connectAdvice =
  'A remembered phone is `ready` at once, if your account can add phones. Any other needs a person: at `awaiting_android_approval` they allow debugging on the phone, and at `awaiting_verification` you verify with `phone_code` and enter the code that they read on it. Refresh to see how far it is.'
const apkFile = z.object({
  id: z.string(),
  originalName: z.string(),
  displayName: z.string().nullable(),
  packageName: z.string().nullable(),
  sizeBytes: z.number(),
  isShared: z.boolean()
})
const apkChoice = apkFile.extend({
  createdAt: z.string().describe('When this file was first uploaded. Uploading it again does not change it.')
})
const apkQuery = z.object({ search: searchFilter('Part of the file name, the name or the package name.') })
const isWanted = (url: URL) => {
  const { search } = parseRouteQuery(url, apkQuery, 'Invalid APK filter.')
  return (apk: Pick<z.output<typeof apkFile>, 'originalName' | 'displayName' | 'packageName'>) =>
    hasText(search, apk.originalName, apk.displayName, apk.packageName)
}
const devices = resource('devices:read', 'devices:write')
const apks = resource('apks:read', 'apks:write')

export const deviceOperations = [
  devices.get(
    '/devices',
    'List external Android devices',
    {
      assistant: {
        rule: 'phones.read',
        name: 'phone.list',
        short: [
          'id',
          'name',
          'connection.state',
          'connection.failure',
          'connection.profile.model',
          'connection.attemptId',
          'connection.attachmentId',
          'remembered'
        ]
      },
      response: z.array(device)
    },
    async () => (await loadExternalDeviceInventory('api')).devices
  ),
  devices.get(
    '/devices/candidates',
    'Discover USB enrollment candidates',
    {
      assistant: { rule: 'phones.enroll', name: 'phone.listCandidates', short: ['candidateId', 'label', 'state'] },
      response: z.array(z.object({ candidateId: z.string(), label: z.string(), state: z.string() }))
    },
    async () => {
      await requireFeature('feature.external-devices', 'api')
      return listExternalUsbCandidates()
    }
  ),
  devices.post(
    '/devices/check',
    'Check an external device endpoint',
    {
      assistant: { rule: 'phones.enroll', name: 'phone.checkAddress' },
      response: z.object({ status: z.string() }),
      body: z.strictObject({ endpoint: z.string().max(80) })
    },
    async (_, body) => {
      await requireFeature('feature.external-devices', 'api')
      return checkExternalTcpEndpoint(() => Promise.resolve(body))
    }
  ),
  devices.post(
    '/devices/wireless-pairings',
    'Pair a phone over Wi-Fi with a code',
    {
      assistant: { rule: 'phones.enroll', name: 'phone.pair' },
      description:
        'On the phone, a person opens Developer options → Wireless debugging → Pair device with pairing code and reads out the address and the code. Both last while that screen is open. Then add the phone with `connectionEndpoint`, or with the address on the screen Wireless debugging if there is none: its port is another one. An administrator has to allow the address in External ADB.',
      response: z.object({
        status: z.string(),
        pairingEndpoint: z.string().optional(),
        connectionEndpoint: z.string().optional()
      }),
      body: z.strictObject({
        endpoint: z.string().max(80).refine(isExternalAdbTcpEndpoint).describe('IPv4 address and port for pairing.'),
        code: z.string().regex(/^[0-9]{6}$/)
      })
    },
    async (_, { endpoint, code }) => {
      await requireFeature('feature.external-devices', 'api')
      return pairExternalWirelessDevice(() => Promise.resolve({ method: 'code', endpoint, password: code }))
    }
  ),
  devices.post(
    '/devices',
    'Enroll an external device',
    {
      assistant: { rule: 'phones.enroll', name: 'phone.add' },
      description: 'Saves the phone without connecting it.',
      response: device,
      body: register,
      status: 201
    },
    async (_, body) => {
      await requireFeature('feature.external-devices', 'api')
      return registerExternalDevice(() => Promise.resolve(body))
    }
  ),
  devices.post(
    '/devices/{id}/operations',
    'Manage an external device connection',
    {
      assistant: [
        { rule: 'phones.connect', name: 'phone.connect', when: { action: 'connect' }, description: connectAdvice },
        { rule: 'phones.connect', name: 'phone.disconnect', when: { action: 'disconnect' } },
        { rule: 'phones.connect', name: 'phone.refresh', when: { action: 'refresh' } },
        { rule: 'phones.enroll', name: 'phone.verify', when: { action: 'verify' } },
        { rule: 'phones.enroll', name: 'phone.enterCode', when: { action: 'enter-code' } },
        { rule: 'phones.enroll', name: 'phone.instructions', when: { action: 'instructions' } },
        {
          rule: 'phones.enroll',
          name: 'phone.remember',
          when: { action: 'remember' },
          description:
            'Later connections skip the verification. The phone has to be ready, and the administrator has to allow remembered devices.'
        },
        { rule: 'phones.enroll', name: 'phone.stopRemembering', when: { action: 'forget-trust' } },
        {
          rule: 'phones.enroll',
          name: 'phone.setUnattendedConnect',
          when: { action: 'unattended-connect' },
          description: 'Whether workflows can connect a remembered phone by themselves.'
        },
        {
          rule: 'phones.enroll',
          name: 'phone.forget',
          losesData: true,
          when: { action: 'forget' },
          description: 'Removes the phone from Rebroid. Nothing on the phone changes.'
        }
      ],
      scopeNote: 'To remember a phone or to turn its unattended connection on also `machines:control`.',
      response: z.union([device, verification, z.strictObject({ id: z.string() })]),
      body: command
    },
    async ({ params, actor }, body) => {
      if (trustsForGood(body)) assertScopesBesides(actor.scopes, { besides: ['machines:control'] })
      return operateExternalDevice(params.id, () => Promise.resolve(consoleCommand(body)))
    }
  ),
  apks.post(
    '/apks/upload',
    'Upload an APK for installation',
    {
      assistant: { rule: 'apk.upload' },
      multipart: true,
      status: 201,
      response: z.object({ id: z.string(), originalName: z.string() })
    },
    ({ actor, request }) => uploadApkWithToken(request, actor)
  ),
  apks.post(
    '/apks/upload-addresses',
    'Get an address to upload an APK to',
    {
      assistant: { rule: 'apk.upload', name: 'apk.createUpload', secret: true },
      description:
        'Takes one file, as the field `apk` of a multipart form, and works once within 10 minutes. The upload answers with the id of the APK, to install it on a device or to create one with it. Anybody who has the address can use it, so send the file yourself.',
      response: transferAddress,
      status: 201
    },
    ({ actor }) => createTransfer(actor, { kind: 'apkUpload' })
  ),
  apks.get(
    '/apks',
    'List personal and shared APKs for installation',
    {
      assistant: {
        rule: 'apk.read',
        name: 'apk.list',
        short: ['id', 'originalName', 'displayName', 'packageName', 'createdAt']
      },
      description: 'The newest first.',
      query: apkQuery,
      response: z.array(apkChoice)
    },
    async ({ url }) => (await readSelectableApks(null)).filter(isWanted(url))
  ),
  apks.get(
    '/apk-library',
    'Review the APK library',
    {
      assistant: {
        rule: 'apk.review',
        name: 'apk.review',
        short: ['id', 'originalName', 'displayName', 'packageName', 'uploads', 'rules.scope', 'rules.reason'],
        permissions: ['apks:review']
      },
      query: apkQuery,
      response: z.array(
        apkFile.extend({
          sha256: z.string().nullable(),
          sizeBytes: z.number().nullable(),
          ownerUserIds: z.array(z.string()),
          uploads: z.number(),
          rules: z.array(z.object({ scope: z.string(), value: z.string(), reason: z.string() }))
        })
      )
    },
    async ({ url }) => (await loadApkLibrary()).entries.filter(isWanted(url))
  ),
  apks.post(
    '/apk-library/operations',
    'Block, unblock, or delete library APKs',
    {
      assistant: [
        { rule: 'apk.review', name: 'apk.block', when: { action: 'block' } },
        { rule: 'apk.review', name: 'apk.unblock', when: { action: 'unblock' } },
        { rule: 'apk.delete', name: 'apk.delete', losesData: true, when: { action: 'delete' } }
      ],
      response: z.object({
        changed: z.array(z.string()),
        skipped: z.array(z.object({ id: z.string(), reason: z.string() })),
        bytesFreed: z.number()
      }),
      body: z.strictObject({
        action: z.enum(['block', 'unblock', 'delete']),
        ids: z.array(z.string().min(1).max(300)).min(1).max(100),
        scope: z.enum(['sha256', 'package']).optional(),
        reason: z.string().max(500).optional()
      })
    },
    async (_, body) => mutateApkLibrary(() => Promise.resolve(body))
  )
]
