import { redroidDefaultContainerArgs, stripManagedRedroidGpuArgs } from '@rebroid/core/android/redroid-runtime'
import { parseAllDocuments, stringify } from 'yaml'
import { z } from 'zod'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { sha256HexPattern } from '@/shared/model/input-limits'
import { displayValuesFromArgs } from '../components/device-form/display-values'
import { deviceDefinitionMaxBytes, deviceDefinitionTooLarge } from './device-definition-limits'
import type { CreateAppFormValues } from '../create/create-app-form.types'
import type { AndroidApplication } from '@/shared/contracts/application'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'
import type { useTranslations } from 'next-intl'

const deviceDefinitionApiVersion = 'rebroid.io/device/v1'
const deviceDefinitionKind = 'ManagedDevice'
const maxAliasCount = 20

const neverTimeout = 'never'
const durationPattern = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/

const parseDuration = (value: string) => {
  const text = value.trim()
  if (text === neverTimeout) return -1
  const match = durationPattern.exec(text)
  if (!text || !match) return null
  const [, hours = '0', minutes = '0', seconds = '0'] = match
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)
}

const formatDuration = (seconds: number) => {
  if (seconds < 0) return neverTimeout
  if (seconds > 0 && seconds % 3600 === 0) return `${seconds / 3600}h`
  if (seconds > 0 && seconds % 60 === 0) return `${seconds / 60}m`
  return `${seconds}s`
}

/** Messages of the schema's own checks, translated by id when the issue is described. */
const issueMessages = { duration: 'duration', sha256: 'sha256' } as const

const duration = z.string().transform((value, context) => {
  const seconds = parseDuration(value)
  if (seconds === null) {
    context.addIssue({ code: 'custom', message: issueMessages.duration })
    return z.NEVER
  }
  return seconds
})

const sha256 = z
  .string()
  .regex(sha256HexPattern, issueMessages.sha256)
  .transform(value => value.toLowerCase())

/**
 * Each `spec` section is optional and strict. A new section is one more entry here, a field on
 * `DeviceDefinition` and a line in `serializeDeviceDefinition` and `toCreateFormValues`.
 */
const specSections = {
  runtime: z.strictObject({
    image: z.string().optional(),
    args: z.string().optional(),
    resources: z
      .strictObject({
        memoryMb: z.number().optional(),
        cpus: z.number().optional()
      })
      .optional()
  }),
  apk: z.strictObject({
    package: z.string().optional(),
    sha256: sha256.optional(),
    fileName: z.string().optional()
  }),
  network: z.strictObject({
    firewall: z.boolean().optional(),
    allowInternet: z.boolean().optional(),
    allowCidrs: z.array(z.string()).optional(),
    /** By name: gateway ids differ between servers, names are what administrators share. */
    egressGateway: z.string().optional()
  }),
  session: z.strictObject({
    idleTimeout: duration.optional()
  })
}

const documentSchema = z.strictObject({
  apiVersion: z.literal(deviceDefinitionApiVersion),
  kind: z.literal(deviceDefinitionKind),
  metadata: z.strictObject({ name: z.string().optional() }).optional(),
  spec: z
    .strictObject({
      runtime: specSections.runtime.optional(),
      apk: specSections.apk.optional(),
      network: specSections.network.optional(),
      session: specSections.session.optional()
    })
    .optional()
})

type DefinitionDocument = z.output<typeof documentSchema>
type Spec = NonNullable<DefinitionDocument['spec']>

/** A device definition as read from a file. Every value is optional; missing ones keep the form's defaults. */
export type DeviceDefinition = {
  name?: string
  runtime?: Spec['runtime']
  apk?: Spec['apk']
  network?: Spec['network']
  session?: { idleTimeoutSeconds?: number }
}

/** Why a file is not a usable definition, as a message id and its values, so the page words it in its language. */
export type DeviceDefinitionError =
  | { key: 'tooLarge'; values: { kb: number } }
  | { key: 'empty' | 'severalDocuments' | 'tooManyAliases' | 'unreadable' | 'draftMissing'; values?: undefined }
  | { key: 'invalidYaml'; values: { detail: string } }
  | { key: 'invalidYamlLine'; values: { line: number; detail: string } }
  | { key: 'notDefinition'; values: { apiVersion: string; kind: string } }
  | { key: 'unknownKeys'; values: { count: number; keys: string } }
  | { key: 'wrongType'; values: { path: string; expected: string } }
  | { key: 'duration' | 'sha256'; values: { path: string } }
  | { key: 'invalid'; values: { path: string; detail: string } }
  | { key: 'invalidFile'; values: { detail: string } }

export type DeviceDefinitionTranslator = ReturnType<typeof useTranslations<'applications.definition'>>

/** The error as a sentence in the active language. */
export const describeDefinitionError = (t: DeviceDefinitionTranslator, error: DeviceDefinitionError) =>
  asDynamicTranslator(t)(`error.${error.key}`, error.values)

export type DeviceDefinitionParseResult =
  { ok: true; definition: DeviceDefinition } | { ok: false; error: DeviceDefinitionError }

const definedEntries = <T extends Record<string, unknown>>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== null && entry !== undefined)) as {
    [Key in keyof T]?: NonNullable<T[Key]>
  }

const failure = (error: DeviceDefinitionError): DeviceDefinitionParseResult => ({ ok: false, error })

const formatPath = (path: readonly PropertyKey[]) =>
  path
    .map((key, index) => {
      if (typeof key === 'number') return `[${key}]`
      return index === 0 ? String(key) : `.${String(key)}`
    })
    .join('')

const describeIssue = (issue: z.core.$ZodIssue): DeviceDefinitionError => {
  if (issue.code === 'unrecognized_keys') {
    const keys = issue.keys.map(key => formatPath([...issue.path, key]))
    return { key: 'unknownKeys', values: { count: keys.length, keys: keys.join(', ') } }
  }
  const path = formatPath(issue.path)
  // apiVersion and kind are checked first, so a type issue is always a present value of the wrong type.
  if (issue.code === 'invalid_type') return { key: 'wrongType', values: { path, expected: issue.expected } }
  if (issue.message === issueMessages.duration || issue.message === issueMessages.sha256) {
    return { key: issue.message, values: { path } }
  }
  return path
    ? { key: 'invalid', values: { path, detail: issue.message } }
    : { key: 'invalidFile', values: { detail: issue.message } }
}

const fromDocument = ({ metadata, spec }: DefinitionDocument): DeviceDefinition => {
  const { session, ...sections } = spec ?? {}
  const definition: DeviceDefinition = { ...sections }
  if (metadata?.name !== undefined) definition.name = metadata.name
  if (session) definition.session = definedEntries({ idleTimeoutSeconds: session.idleTimeout })
  return definition
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Reads one device definition. Values are not range-checked here: the create form does that. */
export const parseDeviceDefinition = (text: string): DeviceDefinitionParseResult => {
  if (new TextEncoder().encode(text).length > deviceDefinitionMaxBytes) {
    return failure(deviceDefinitionTooLarge)
  }
  const documents = parseAllDocuments(text, { prettyErrors: false })
  if (!Array.isArray(documents) || documents.length === 0) return failure({ key: 'empty' })
  if (documents.length > 1) return failure({ key: 'severalDocuments' })
  const [document] = documents
  const [syntaxError] = document.errors
  if (syntaxError) {
    const line = syntaxError.linePos?.[0].line
    const detail = syntaxError.message.split('\n')[0]
    return failure(
      line ? { key: 'invalidYamlLine', values: { line, detail } } : { key: 'invalidYaml', values: { detail } }
    )
  }
  let value: unknown
  try {
    value = document.toJS({ maxAliasCount })
  } catch {
    return failure({ key: 'tooManyAliases' })
  }
  if (!isRecord(value) || value.apiVersion !== deviceDefinitionApiVersion || value.kind !== deviceDefinitionKind) {
    return failure({
      key: 'notDefinition',
      values: { apiVersion: deviceDefinitionApiVersion, kind: deviceDefinitionKind }
    })
  }
  const parsed = documentSchema.safeParse(value)
  if (!parsed.success) return failure(describeIssue(parsed.error.issues[0]))
  return { ok: true, definition: fromDocument(parsed.data) }
}

const nonEmpty = <T extends Record<string, unknown>>(value: T) => (Object.keys(value).length > 0 ? value : undefined)

/**
 * Writes a device's stored configuration. Runtime state, ownership, profiles, files, transport and the
 * GPU arguments that come from the host rendering setting stay out, so the file describes only the setup.
 */
export const serializeDeviceDefinition = (device: AndroidApplication, apkSha256: string | null) => {
  const { runtime, network, apk } = device
  const document = {
    apiVersion: deviceDefinitionApiVersion,
    kind: deviceDefinitionKind,
    metadata: { name: device.name },
    spec: definedEntries({
      runtime: definedEntries({
        image: runtime.image,
        args: stripManagedRedroidGpuArgs(runtime.containerArgs),
        resources: nonEmpty(
          definedEntries({ memoryMb: runtime.resources.memoryLimitMb, cpus: runtime.resources.cpuLimitCpus })
        )
      }),
      apk: nonEmpty(definedEntries({ package: apk.packageName, sha256: apkSha256, fileName: apk.originalName })),
      network: {
        firewall: network.policy.enabled,
        allowInternet: network.policy.allowInternet,
        allowCidrs: network.policy.allowCidrs,
        ...(device.egressRoute ? { egressGateway: device.egressRoute.gatewayName } : {})
      },
      session: { idleTimeout: formatDuration(runtime.inactivityTimeoutSeconds) }
    })
  }
  return stringify(document, { indent: 2, lineWidth: 0 })
}

/** What the person creating the device may change. Locked fields keep the form's defaults. */
export type DeviceDefinitionFieldAccess = {
  canChangeBaseImage: boolean
  canChangeContainerArgs: boolean
  canChangeResources: boolean
  canChangeSessionLimit: boolean
  /** Whether the Firewall feature is on. */
  firewallEnabled: boolean
  /** Whether the account may change network access, regardless of the feature. */
  canConfigureEgress: boolean
  canUseInternet: boolean
  /** Whether the Egress gateways feature is on. */
  egressGatewaysEnabled: boolean
  canUseEgressGateways: boolean
  /** The gateways on this server, or null when they could not be read. */
  egressGateways: EgressGatewayOption[] | null
}

/** Why a value from the file was not applied. */
export type NotAppliedReason =
  | 'image'
  | 'args'
  | 'resources'
  | 'session'
  | 'firewallOff'
  | 'network'
  | 'internet'
  | 'egressOff'
  | 'egress'
  | 'egressUnread'
  | 'egressUnknown'

/** A value from the file that the form did not take, with the reason. `startsDirect` marks a gateway left out. */
export type NotAppliedValue = { setting: string; value: string; reason: NotAppliedReason; startsDirect?: true }

/** The settings an imported file can fill, in form order. */
export type DefinitionSetting = 'name' | 'image' | 'args' | 'resources' | 'network' | 'route' | 'timeout' | 'apk'

/** Why a value was not applied, as a sentence in the active language. */
export const describeNotApplied = (t: DeviceDefinitionTranslator, { reason, startsDirect }: NotAppliedValue) =>
  startsDirect ? t('startsDirect', { reason: t(`reason.${reason}`) }) : t(`reason.${reason}`)

/** Why the file's gateway could not be used, or null when the person may route the device through it. */
const egressGatewayReason = (
  access: DeviceDefinitionFieldAccess,
  networkReason: NotAppliedReason | null
): NotAppliedReason | null => {
  if (networkReason) return networkReason
  if (!access.egressGatewaysEnabled) return 'egressOff'
  if (!access.canUseEgressGateways) return 'egress'
  if (!access.egressGateways) return 'egressUnread'
  return null
}

const displayArgPattern = /^androidboot\.redroid_(?:width|height|dpi)=/
const defaultArgs = new Set(redroidDefaultContainerArgs)

/** Arguments beyond the display size and the ReDroid defaults the create form adds itself. */
const redroidExtraArgs = (args: string) =>
  args
    .split(/\s+/)
    .filter(arg => arg && !displayArgPattern.test(arg) && !defaultArgs.has(arg))
    .join(' ')

const runtimeArgsValues = (args: string, redroid: boolean, defaults: CreateAppFormValues) => {
  if (!redroid) return { customContainerArgs: args.trim() }
  const display = displayValuesFromArgs(args)
  return {
    // A named profile keeps the form's custom size defaults for when the person switches to custom.
    ...(display.redroidDisplayProfileId === 'custom'
      ? display
      : { redroidDisplayProfileId: display.redroidDisplayProfileId }),
    redroidExtraArgs: redroidExtraArgs(args),
    customContainerArgs: defaults.customContainerArgs
  }
}

/**
 * Maps a definition onto the create form. Values the person may not change keep the defaults and are
 * listed as not applied, unless the file asks for the default anyway.
 */
export const toCreateFormValues = (
  definition: DeviceDefinition,
  {
    defaults,
    access,
    isRedroidImage
  }: { defaults: CreateAppFormValues; access: DeviceDefinitionFieldAccess; isRedroidImage: (image: string) => boolean }
) => {
  const values: CreateAppFormValues = { ...defaults }
  const notApplied: NotAppliedValue[] = []
  /** Plain names of the settings the file filled, in form order, for the import notice. */
  const applied = new Set<DefinitionSetting>()
  const reportNotApplied = (setting: string, value: string, reason: NotAppliedReason, startsDirect?: true) =>
    notApplied.push({ setting, value, reason, ...(startsDirect ? { startsDirect } : {}) })
  const { runtime, network, session } = definition

  if (definition.name !== undefined) {
    values.name = definition.name
    applied.add('name')
  }

  if (runtime?.image !== undefined) {
    if (access.canChangeBaseImage) {
      values.containerImage = runtime.image
      applied.add('image')
    } else if (runtime.image !== defaults.containerImage) reportNotApplied('spec.runtime.image', runtime.image, 'image')
  }
  if (runtime?.args !== undefined) {
    if (access.canChangeContainerArgs) {
      Object.assign(values, runtimeArgsValues(runtime.args, isRedroidImage(values.containerImage), defaults))
      applied.add('args')
    } else if (runtime.args.trim()) reportNotApplied('spec.runtime.args', runtime.args, 'args')
  }
  for (const [key, field] of [
    ['memoryMb', 'memoryLimitMb'],
    ['cpus', 'cpuLimitCpus']
  ] as const) {
    const value = runtime?.resources?.[key]
    if (value === undefined) continue
    if (access.canChangeResources) {
      values[field] = String(value)
      applied.add('resources')
    } else reportNotApplied(`spec.runtime.resources.${key}`, String(value), 'resources')
  }

  if (network) {
    let networkReason: NotAppliedReason | null = null
    if (!access.firewallEnabled) networkReason = 'firewallOff'
    else if (!access.canConfigureEgress) networkReason = 'network'
    for (const [key, field] of [
      ['firewall', 'networkPolicyEnabled'],
      ['allowInternet', 'networkPolicyAllowInternet']
    ] as const) {
      const value = network[key]
      if (value === undefined) continue
      const reason = networkReason ?? (access.canUseInternet ? null : 'internet')
      if (!reason) {
        values[field] = value
        applied.add('network')
      } else if (value !== defaults[field]) reportNotApplied(`spec.network.${key}`, String(value), reason)
    }
    if (network.allowCidrs !== undefined) {
      if (!networkReason) {
        values.networkPolicyAllowCidrs = network.allowCidrs
        applied.add('network')
      } else if (network.allowCidrs.length)
        reportNotApplied('spec.network.allowCidrs', network.allowCidrs.join(', '), networkReason)
    }
    // A gateway that cannot be used never blocks the import: the device starts Direct and the form says so.
    if (network.egressGateway !== undefined) {
      const name = network.egressGateway
      const gateway = access.egressGateways?.find(option => option.name === name)
      const reason = egressGatewayReason(access, networkReason) ?? (gateway ? null : 'egressUnknown')
      if (gateway && !reason) {
        values.egressGatewayId = gateway.id
        applied.add('route')
      } else reportNotApplied('spec.network.egressGateway', name, reason ?? 'egressUnknown', true)
    }
  }

  const timeout = session?.idleTimeoutSeconds
  if (timeout !== undefined) {
    if (access.canChangeSessionLimit) {
      values.inactivityTimeoutSeconds = String(timeout)
      applied.add('timeout')
    } else if (String(timeout) !== defaults.inactivityTimeoutSeconds)
      reportNotApplied('spec.session.idleTimeout', formatDuration(timeout), 'session')
  }

  return { values, notApplied, applied: [...applied] }
}
