import {
  isReservedWorkspaceVariable,
  isWorkspaceImageReference,
  isWorkspaceVariableName,
  workspaceAudiences,
  workspaceHomeModes,
  workspaceTemplateLimits,
  type WorkspaceAudience,
  type WorkspaceHomeMode
} from '@rebroid/core/contracts/container-workspace-values'
import { localHostId } from '@rebroid/core/contracts/host-values'
import { isPrivateNetworkCidr, normalizeIpv4Cidr } from '@rebroid/core/firewall/policy'
import { machineColorOf, type MachineColorKey } from '@rebroid/core/machines/colors'
import { formatCommandLine, parseCommandLine } from '@/shared/model/command-line'
import { displayNameLength } from '@/shared/model/input-limits'
import { memoryMbOf, sizeLimits, sizeText, sizeValue } from '../create/workspace-draft'
import type {
  ContainerWorkspaceCatalog,
  ContainerWorkspaceCatalogImage,
  SaveWorkspaceTemplateInput,
  WorkspaceTemplate,
  WorkspaceTemplateSettings,
  WorkspaceVariable
} from '@/shared/contracts/container-workspaces'
import type { OutboundAccessMode } from '@/shared/model/network/outbound-policy'

const mbPerGib = 1024

/** When the containers of a template stop by themselves. The API writes these as null, minutes and 0. */
export const idleStops = ['deployment', 'own', 'never'] as const
type IdleStop = (typeof idleStops)[number]

/** What the editor holds. Numbers are text, as they are typed. */
export type TemplateDraft = {
  name: string
  description: string
  /** Null for the colour of the name's first letter. */
  color: MachineColorKey | null
  image: SaveWorkspaceTemplateInput['image']
  enabled: boolean
  memoryGib: string
  cpus: string
  home: WorkspaceHomeMode
  audience: WorkspaceAudience
  groupIds: string[]
  /** Where its containers run, or null for any server. */
  servers: string[] | null
  access: OutboundAccessMode
  /** Null for the server's own connection, and empty while a gateway is still to be chosen. */
  egressGatewayId: string | null
  localNetworks: string[]
  /** An address that is typed and not in the list yet. */
  localEntry: string
  containersPerUser: string
  idleStop: IdleStop
  idleMinutes: string
  clipboard: boolean
  uploads: boolean
  downloads: boolean
  appArguments: string
  environment: WorkspaceVariable[]
  commandLine: string
}

/** The fields of each collapsed section, for its summary and for what is marked in it. */
export const sectionFields = {
  limits: ['containersPerUser', 'idleStop', 'idleMinutes'],
  screen: ['clipboard', 'uploads', 'downloads'],
  startUp: ['appArguments', 'environment', 'commandLine']
} as const satisfies Record<string, readonly (keyof TemplateDraft)[]>

/** Where the names the server uses for a refused field show in the editor. */
const serverFields: readonly [path: string, field: keyof TemplateDraft][] = [
  ['name', 'name'],
  ['description', 'description'],
  ['color', 'color'],
  ['image', 'image'],
  ['groupIds', 'groupIds'],
  ['servers', 'servers'],
  ['containersPerUser', 'containersPerUser'],
  ['settings.memoryMb', 'memoryGib'],
  ['settings.cpus', 'cpus'],
  ['settings.idleMinutes', 'idleMinutes'],
  ['settings.network.egressGatewayId', 'egressGatewayId'],
  ['settings.network.localNetworks', 'localNetworks'],
  ['settings.appArguments', 'appArguments'],
  ['settings.environment', 'environment'],
  ['settings.command', 'commandLine']
]

/** The first message of the server for each field that the editor shows. */
export const refusedFields = (errors: Readonly<Record<string, string[]>> = {}) => {
  const refused: Partial<Record<keyof TemplateDraft, string>> = {}
  for (const [path, [message]] of Object.entries(errors)) {
    const field = serverFields.find(([name]) => path === name || path.startsWith(`${name}.`))?.[1]
    if (field && message) refused[field] ??= message
  }
  return refused
}

/** The id as people know it, without that of the registry it comes from. */
export const imageIdText = (id: string) => id.slice(id.indexOf(':') + 1)

export const catalogueImage = (catalog: ContainerWorkspaceCatalog, image: TemplateDraft['image']) =>
  image.source === 'catalogue' ? catalog.images.find(({ id }) => id === image.id) : undefined

/** An own image, whose needs nobody knows, starts with the size of a desktop. */
const ownImageSize: Pick<ContainerWorkspaceCatalogImage, 'defaults'> = { defaults: { memoryMb: 2048, cpus: 2 } }

const defaultSize = (catalog: ContainerWorkspaceCatalog, image: TemplateDraft['image']) =>
  sizeText({ memoryGib: null, cpus: null }, catalogueImage(catalog, image) ?? ownImageSize, sizeLimits(catalog))

export const newDraft = (catalog: ContainerWorkspaceCatalog, image: TemplateDraft['image']): TemplateDraft => ({
  name: catalogueImage(catalog, image)?.name ?? '',
  description: '',
  color: null,
  image,
  enabled: true,
  ...defaultSize(catalog, image),
  home: 'kept',
  audience: 'everyone',
  groupIds: [],
  servers: null,
  access: 'internet',
  egressGatewayId: null,
  localNetworks: [],
  localEntry: '',
  containersPerUser: '1',
  idleStop: 'deployment',
  idleMinutes: String(catalog.idleMinutes ?? 60),
  clipboard: true,
  uploads: true,
  downloads: true,
  appArguments: '',
  environment: [],
  commandLine: ''
})

const idleStopOf = (minutes: number | null): IdleStop => {
  if (minutes === null) return 'deployment'
  return minutes === 0 ? 'never' : 'own'
}

const accessOf = ({ internet, allLocalNetworks }: WorkspaceTemplateSettings['network']): OutboundAccessMode => {
  if (!internet) return 'approved'
  return allLocalNetworks ? 'unrestricted' : 'internet'
}

const settingsDraft = (settings: WorkspaceTemplateSettings) => ({
  memoryGib: String(settings.memoryMb / mbPerGib),
  cpus: String(settings.cpus),
  access: accessOf(settings.network),
  egressGatewayId: settings.network.egressGatewayId,
  localNetworks: settings.network.localNetworks,
  idleStop: idleStopOf(settings.idleMinutes),
  ...(settings.idleMinutes ? { idleMinutes: String(settings.idleMinutes) } : {}),
  clipboard: settings.clipboard,
  uploads: settings.uploads,
  downloads: settings.downloads,
  appArguments: settings.appArguments,
  environment: settings.environment,
  commandLine: formatCommandLine(settings.command)
})

/** A value of a newer orchestrator reads as the one that loses and gives away least. */
const known = <Value extends string>(values: readonly Value[], value: string | undefined, fallback: Value) =>
  values.find(candidate => candidate === value) ?? fallback

export const homeOf = ({ home }: Pick<WorkspaceTemplate, 'home'>) => known(workspaceHomeModes, home, 'kept')

const imageOf = ({ image, management }: WorkspaceTemplate): TemplateDraft['image'] =>
  image.id === null
    ? { source: 'own', reference: management?.imageReference ?? '' }
    : { source: 'catalogue', id: image.id }

/** Groups that were deleted since the template was saved give nobody access, so they are left out. */
const existing = (groupIds: readonly string[], groups: readonly { id: string }[]) =>
  groupIds.filter(id => groups.some(group => group.id === id))

/** A saved template as the editor shows it. Settings this release cannot read are the ones of a new template. */
export const draftOf = (
  template: WorkspaceTemplate,
  catalog: ContainerWorkspaceCatalog,
  groups: readonly { id: string }[]
): TemplateDraft => {
  const { management } = template
  return {
    ...newDraft(catalog, imageOf(template)),
    name: template.name,
    description: template.description,
    color: machineColorOf(template.color),
    enabled: template.enabled,
    home: homeOf(template),
    audience: known(workspaceAudiences, management?.audience, 'groups'),
    groupIds: existing(management?.groupIds ?? [], groups),
    servers: management?.servers ?? null,
    containersPerUser: String(template.containersPerUser),
    ...(management?.settings ? settingsDraft(management.settings) : {})
  }
}

/** Puts another image in the draft. The name and the size follow it as long as they are those of the last one. */
export const withImage = (
  draft: TemplateDraft,
  image: TemplateDraft['image'],
  catalog: ContainerWorkspaceCatalog
): TemplateDraft => {
  const before = newDraft(catalog, draft.image)
  const after = newDraft(catalog, image)
  const untouchedSize = draft.memoryGib === before.memoryGib && draft.cpus === before.cpus
  return {
    ...draft,
    image,
    name: draft.name === before.name ? after.name : draft.name,
    ...(untouchedSize ? { memoryGib: after.memoryGib, cpus: after.cpus } : {})
  }
}

const wholeNumber = (text: string, range: { min: number; max: number }) => {
  const value = sizeValue(text, range)
  return value !== null && Number.isInteger(value) ? value : null
}

export type VariableProblem = 'variableName' | 'variableReserved' | 'variableTwice'

const isBlank = ({ name, value }: WorkspaceVariable) => !name.trim() && !value

/** What keeps each variable from being saved. An empty row is not one. */
export const variableProblems = (environment: readonly WorkspaceVariable[]): (VariableProblem | null)[] => {
  const seen = new Set<string>()
  return environment.map(variable => {
    if (isBlank(variable)) return null
    const name = variable.name.trim()
    if (!isWorkspaceVariableName(name)) return 'variableName'
    if (isReservedWorkspaceVariable(name)) return 'variableReserved'
    if (seen.has(name)) return 'variableTwice'
    seen.add(name)
    return null
  })
}

type CommandProblem = 'commandIncomplete' | 'commandEmptyArgument' | 'commandTooLong'

const commandProblem = (line: string): CommandProblem | null => {
  const { command, complete } = parseCommandLine(line)
  if (!complete) return 'commandIncomplete'
  if (command.includes('')) return 'commandEmptyArgument'
  const { commandArguments, commandArgument } = workspaceTemplateLimits
  return command.length > commandArguments || command.some(entry => entry.length > commandArgument)
    ? 'commandTooLong'
    : null
}

type ProblemCode =
  | 'nameTooShort'
  | 'imageReference'
  | 'imageUnknown'
  | 'outOfRange'
  | 'localNotAdded'
  | 'gatewayMissing'
  | 'serversMissing'
  | 'serversWithoutGateway'
  | 'variables'
  | CommandProblem
export type DraftProblems = Partial<Record<keyof TemplateDraft, ProblemCode>>

const imageProblem = ({ image }: TemplateDraft, catalog: ContainerWorkspaceCatalog) => {
  if (image.source === 'catalogue') return catalogueImage(catalog, image) ? null : 'imageUnknown'
  return isWorkspaceImageReference(image.reference.trim()) ? null : 'imageReference'
}

/** A gateway carries internet traffic, so there is no route to choose without it. */
export const hasInternet = ({ access }: Pick<TemplateDraft, 'access'>) => access !== 'approved'

const listsNetworks = ({ access }: TemplateDraft) => access !== 'unrestricted'

/** Egress gateways are on Rebroid's own server alone. */
const serversProblem = ({ servers, ...draft }: TemplateDraft) => {
  if (servers?.length === 0) return 'serversMissing'
  return servers && hasInternet(draft) && draft.egressGatewayId && !servers.includes(localHostId)
    ? 'serversWithoutGateway'
    : null
}

/** What keeps the draft from being saved, by field. `workspaceTemplates.problems.*` words each. */
export const draftProblems = (draft: TemplateDraft, catalog: ContainerWorkspaceCatalog): DraftProblems => {
  const limits = sizeLimits(catalog)
  const command = commandProblem(draft.commandLine)
  const image = imageProblem(draft, catalog)
  const servers = serversProblem(draft)
  return {
    ...(draft.name.trim().length < displayNameLength.min ? { name: 'nameTooShort' } : {}),
    ...(image ? { image } : {}),
    ...(servers ? { servers } : {}),
    ...(sizeValue(draft.memoryGib, limits.memoryGib) === null ? { memoryGib: 'outOfRange' } : {}),
    ...(sizeValue(draft.cpus, limits.cpus) === null ? { cpus: 'outOfRange' } : {}),
    ...(listsNetworks(draft) && draft.localEntry.trim() ? { localEntry: 'localNotAdded' } : {}),
    ...(hasInternet(draft) && draft.egressGatewayId === '' ? { egressGatewayId: 'gatewayMissing' } : {}),
    ...(wholeNumber(draft.containersPerUser, workspaceTemplateLimits.containersPerUser) === null
      ? { containersPerUser: 'outOfRange' }
      : {}),
    ...(draft.idleStop === 'own' && wholeNumber(draft.idleMinutes, workspaceTemplateLimits.idleMinutes) === null
      ? { idleMinutes: 'outOfRange' }
      : {}),
    ...(variableProblems(draft.environment).some(Boolean) ? { environment: 'variables' } : {}),
    ...(command ? { commandLine: command } : {})
  }
}

const idleMinutesOf = ({ idleStop, idleMinutes }: TemplateDraft) => {
  if (idleStop === 'deployment') return null
  return idleStop === 'never' ? 0 : Number(idleMinutes)
}

/** Whether the app of an image takes arguments. Those typed for another image are not sent. */
export const takesArguments = (draft: TemplateDraft, catalog: ContainerWorkspaceCatalog) =>
  catalogueImage(catalog, draft.image)?.takesArguments ?? false

/** The request that saves a draft without problems. */
export const requestOf = (draft: TemplateDraft, catalog: ContainerWorkspaceCatalog): SaveWorkspaceTemplateInput => ({
  name: draft.name.trim(),
  description: draft.description.trim(),
  color: draft.color,
  enabled: draft.enabled,
  image: draft.image.source === 'own' ? { source: 'own', reference: draft.image.reference.trim() } : draft.image,
  home: draft.home,
  containersPerUser: Number(draft.containersPerUser),
  audience: draft.audience,
  groupIds: draft.audience === 'groups' ? draft.groupIds : [],
  servers: draft.servers,
  settings: {
    memoryMb: memoryMbOf(Number(draft.memoryGib)),
    cpus: Number(draft.cpus),
    idleMinutes: idleMinutesOf(draft),
    clipboard: draft.clipboard,
    uploads: draft.uploads,
    downloads: draft.downloads,
    network: {
      internet: hasInternet(draft),
      localNetworks: listsNetworks(draft) ? draft.localNetworks : [],
      allLocalNetworks: draft.access === 'unrestricted',
      egressGatewayId: hasInternet(draft) ? draft.egressGatewayId : null
    },
    appArguments: takesArguments(draft, catalog) ? draft.appArguments.trim() : '',
    environment: draft.environment
      .filter(variable => !isBlank(variable))
      .map(({ name, value }) => ({ name: name.trim(), value })),
    command: parseCommandLine(draft.commandLine).command
  }
})

type NetworkEntryProblem = { code: 'empty' | 'invalid' | 'notLocal' | 'listed' | 'tooMany'; entry: string }

/** What is wrong with one local address, or null. */
export const localNetworkProblem = (entry: string): NetworkEntryProblem | null => {
  const cidr = normalizeIpv4Cidr(entry)
  if (!cidr) return { code: 'invalid', entry }
  return isPrivateNetworkCidr(cidr) ? null : { code: 'notLocal', entry }
}

/** Adds typed or pasted local addresses to the list, or says which of them cannot be. */
export const addLocalNetworks = (
  current: readonly string[],
  text: string
): { networks: string[] } | { problem: NetworkEntryProblem } => {
  const entries = text.split(/[\s,]+/).filter(Boolean)
  const networks = [...current]
  for (const entry of entries) {
    const problem = localNetworkProblem(entry)
    if (problem) return { problem }
    const cidr = normalizeIpv4Cidr(entry)
    if (cidr && !networks.includes(cidr)) networks.push(cidr)
  }
  if (!entries.length) return { problem: { code: 'empty', entry: '' } }
  if (networks.length === current.length) return { problem: { code: 'listed', entry: entries[0] } }
  if (networks.length > workspaceTemplateLimits.localNetworks) return { problem: { code: 'tooMany', entry: '' } }
  return { networks }
}
