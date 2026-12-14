import { redroidDefaultContainerArgs, stripManagedRedroidGpuArgs } from '@rebroid/core/android/redroid-runtime'
import { parseAllDocuments, stringify } from 'yaml'
import { z } from 'zod'
import { sha256HexPattern } from '@/shared/model/input-limits'
import { displayValuesFromArgs } from '../components/device-form/display-values'
import { deviceDefinitionMaxBytes, deviceDefinitionTooLargeMessage } from './device-definition-limits'
import type { CreateAppFormValues } from '../create/create-app-form.types'
import type { AndroidApplication } from '@/shared/contracts/application'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'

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

const duration = z.string().transform((value, context) => {
  const seconds = parseDuration(value)
  if (seconds === null) {
    context.addIssue({ code: 'custom', message: 'use a duration such as 30s, 15m or 2h, or never' })
    return z.NEVER
  }
  return seconds
})

const sha256 = z
  .string()
  .regex(sha256HexPattern, 'expected a 64-character hexadecimal SHA-256 hash')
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

export type DeviceDefinitionParseResult = { ok: true; definition: DeviceDefinition } | { ok: false; error: string }

const definedEntries = <T extends Record<string, unknown>>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== null && entry !== undefined)) as {
    [Key in keyof T]?: NonNullable<T[Key]>
  }

const failure = (error: string): DeviceDefinitionParseResult => ({ ok: false, error })

const formatPath = (path: readonly PropertyKey[]) =>
  path
    .map((key, index) => {
      if (typeof key === 'number') return `[${key}]`
      return index === 0 ? String(key) : `.${String(key)}`
    })
    .join('')

const describeIssue = (issue: z.core.$ZodIssue) => {
  if (issue.code === 'unrecognized_keys') {
    const keys = issue.keys.map(key => formatPath([...issue.path, key]))
    return `${keys.length === 1 ? 'Unknown key' : 'Unknown keys'} ${keys.join(', ')}.`
  }
  const path = formatPath(issue.path)
  // apiVersion and kind are checked first, so a type issue is always a present value of the wrong type.
  if (issue.code === 'invalid_type') return `${path}: expected ${issue.expected}.`
  return `${path || 'The file'}: ${issue.message}.`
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
    return failure(deviceDefinitionTooLargeMessage)
  }
  const documents = parseAllDocuments(text, { prettyErrors: false })
  if (!Array.isArray(documents) || documents.length === 0) return failure('The file is empty.')
  if (documents.length > 1) return failure('The file has several YAML documents. Put one device in each file.')
  const [document] = documents
  const [syntaxError] = document.errors
  if (syntaxError) {
    const line = syntaxError.linePos?.[0].line
    return failure(`The file is not valid YAML${line ? ` (line ${line})` : ''}: ${syntaxError.message.split('\n')[0]}`)
  }
  let value: unknown
  try {
    value = document.toJS({ maxAliasCount })
  } catch {
    return failure('The file uses too many YAML aliases.')
  }
  if (!isRecord(value) || value.apiVersion !== deviceDefinitionApiVersion || value.kind !== deviceDefinitionKind) {
    return failure(
      'This is not a Rebroid device definition. ' +
        `Expected apiVersion ${deviceDefinitionApiVersion} and kind ${deviceDefinitionKind}.`
    )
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

/** A value from the file that the form did not take, with the reason. */
export type NotAppliedValue = { setting: string; value: string; reason: string }

const lockedReasons = {
  image: 'Your account cannot choose the Android image.',
  args: 'Your account cannot change runtime arguments.',
  resources: 'Your account cannot change resource limits.',
  session: 'Your account cannot change the idle timeout.',
  firewallOff: 'The Firewall feature is off.',
  network: 'Your account cannot change network access.',
  internet: 'Your account cannot allow unrestricted internet access.',
  egressOff: 'The Egress gateways feature is off.',
  egress: 'Your account cannot use egress gateways.',
  egressUnread: 'Egress gateways could not be loaded.',
  egressUnknown: 'No egress gateway has this name on this server.'
}

/** Why the file's gateway could not be used, or null when the person may route the device through it. */
const egressGatewayReason = (access: DeviceDefinitionFieldAccess, networkReason: string | null) => {
  if (networkReason) return networkReason
  if (!access.egressGatewaysEnabled) return lockedReasons.egressOff
  if (!access.canUseEgressGateways) return lockedReasons.egress
  if (!access.egressGateways) return lockedReasons.egressUnread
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
  const applied = new Set<string>()
  const reportNotApplied = (setting: string, value: string, reason: string) =>
    notApplied.push({ setting, value, reason })
  const { runtime, network, session } = definition

  if (definition.name !== undefined) {
    values.name = definition.name
    applied.add('name')
  }

  if (runtime?.image !== undefined) {
    if (access.canChangeBaseImage) {
      values.containerImage = runtime.image
      applied.add('Android image')
    } else if (runtime.image !== defaults.containerImage)
      reportNotApplied('spec.runtime.image', runtime.image, lockedReasons.image)
  }
  if (runtime?.args !== undefined) {
    if (access.canChangeContainerArgs) {
      Object.assign(values, runtimeArgsValues(runtime.args, isRedroidImage(values.containerImage), defaults))
      applied.add('runtime arguments')
    } else if (runtime.args.trim()) reportNotApplied('spec.runtime.args', runtime.args, lockedReasons.args)
  }
  for (const [key, field] of [
    ['memoryMb', 'memoryLimitMb'],
    ['cpus', 'cpuLimitCpus']
  ] as const) {
    const value = runtime?.resources?.[key]
    if (value === undefined) continue
    if (access.canChangeResources) {
      values[field] = String(value)
      applied.add('resource limits')
    } else reportNotApplied(`spec.runtime.resources.${key}`, String(value), lockedReasons.resources)
  }

  if (network) {
    let networkReason: string | null = null
    if (!access.firewallEnabled) networkReason = lockedReasons.firewallOff
    else if (!access.canConfigureEgress) networkReason = lockedReasons.network
    for (const [key, field] of [
      ['firewall', 'networkPolicyEnabled'],
      ['allowInternet', 'networkPolicyAllowInternet']
    ] as const) {
      const value = network[key]
      if (value === undefined) continue
      const reason = networkReason ?? (access.canUseInternet ? null : lockedReasons.internet)
      if (!reason) {
        values[field] = value
        applied.add('network access')
      } else if (value !== defaults[field]) reportNotApplied(`spec.network.${key}`, String(value), reason)
    }
    if (network.allowCidrs !== undefined) {
      if (!networkReason) {
        values.networkPolicyAllowCidrs = network.allowCidrs
        applied.add('network access')
      } else if (network.allowCidrs.length)
        reportNotApplied('spec.network.allowCidrs', network.allowCidrs.join(', '), networkReason)
    }
    // A gateway that cannot be used never blocks the import: the device starts Direct and the form says so.
    if (network.egressGateway !== undefined) {
      const name = network.egressGateway
      const gateway = access.egressGateways?.find(option => option.name === name)
      const reason = egressGatewayReason(access, networkReason) ?? (gateway ? null : lockedReasons.egressUnknown)
      if (gateway && !reason) {
        values.egressGatewayId = gateway.id
        applied.add('internet route')
      } else reportNotApplied('spec.network.egressGateway', name, `${reason} The device starts Direct.`)
    }
  }

  const timeout = session?.idleTimeoutSeconds
  if (timeout !== undefined) {
    if (access.canChangeSessionLimit) {
      values.inactivityTimeoutSeconds = String(timeout)
      applied.add('idle timeout')
    } else if (String(timeout) !== defaults.inactivityTimeoutSeconds)
      reportNotApplied('spec.session.idleTimeout', formatDuration(timeout), lockedReasons.session)
  }

  return { values, notApplied, applied: [...applied] }
}
