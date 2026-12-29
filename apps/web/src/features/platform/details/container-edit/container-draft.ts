import {
  containerMountTypes,
  environmentNamePattern,
  fixedAddressProblem,
  hostPortsClash,
  isMountSource,
  minContainerMemoryBytes,
  minContainerNanoCpus,
  mountTargetPattern,
  nanoCpusPerCpu,
  portProtocols,
  restartPolicyNames
} from '@rebroid/core/contracts/docker-values'
import type {
  ContainerChanges,
  ContainerMountInput,
  ContainerPortInput,
  ContainerSettingValues
} from '@rebroid/core/contracts/docker'

const mebibyte = 1024 ** 2

type SavedVariable = ContainerSettingValues['env'][number]
type SavedPort = ContainerSettingValues['ports'][number]
type SavedMount = ContainerSettingValues['mounts'][number]

/** Rows keep their id while they are edited. `saved` is what a row was when the form opened, and null for a new one. */
export type VariableDraft = { id: string; name: string; value: string; saved: SavedVariable | null }
export type PortDraft = {
  id: string
  containerPort: string
  protocol: string
  /** Empty for all addresses of the host. */
  hostIp: string
  /** Empty for a free one that Docker chooses. */
  hostPort: string
  saved: SavedPort | null
}
export type MountDraft = {
  id: string
  type: string
  /** Empty for a volume without a name and for a temporary folder. */
  source: string
  target: string
  readOnly: boolean
  saved: SavedMount | null
}
export type LimitsDraft = { hasMemory: boolean; memoryMib: string; hasCpus: boolean; cpus: string }
export type RestartDraft = { policy: string; hasRetries: boolean; retries: string }

export type ContainerDraft = {
  env: VariableDraft[]
  ports: PortDraft[]
  mounts: MountDraft[]
  limits: LimitsDraft
  restart: RestartDraft
}

const portText = (port: number | null) => (port === null ? '' : String(port))

export const portDraftOf = (saved: SavedPort, index: number): PortDraft => ({
  id: `port:${index}`,
  containerPort: String(saved.containerPort),
  protocol: saved.protocol,
  hostIp: saved.hostIp ?? '',
  hostPort: portText(saved.hostPort),
  saved
})

/** What fields show of the limits. Rounding is only for the eye: a limit that nobody changed is sent as it was. */
const limitsDraftOf = ({ memoryBytes, nanoCpus }: ContainerSettingValues['limits']): LimitsDraft => ({
  hasMemory: memoryBytes !== null,
  memoryMib: memoryBytes === null ? '' : String(Number((memoryBytes / mebibyte).toFixed(2))),
  hasCpus: nanoCpus !== null,
  cpus: nanoCpus === null ? '' : String(Number((nanoCpus / nanoCpusPerCpu).toFixed(3)))
})

const restartDraftOf = ({ name, maximumRetries }: ContainerSettingValues['restartPolicy']): RestartDraft => ({
  policy: name,
  hasRetries: maximumRetries > 0,
  retries: maximumRetries > 0 ? String(maximumRetries) : ''
})

export const draftOf = (values: ContainerSettingValues): ContainerDraft => ({
  env: values.env.map((saved, index) => ({ id: `variable:${index}`, name: saved.name, value: saved.value, saved })),
  ports: values.ports.map(portDraftOf),
  mounts: values.mounts.map((saved, index) => ({
    id: `mount:${index}`,
    type: saved.type,
    source: saved.source ?? '',
    target: saved.target,
    readOnly: saved.readOnly,
    saved
  })),
  limits: limitsDraftOf(values.limits),
  restart: restartDraftOf(values.restartPolicy)
})

export const newVariable = (id: string): VariableDraft => ({ id, name: '', value: '', saved: null })
export const newPort = (id: string): PortDraft => ({
  id,
  containerPort: '',
  protocol: 'tcp',
  hostIp: '',
  hostPort: '',
  saved: null
})
export const newMount = (id: string): MountDraft => ({
  id,
  type: 'volume',
  source: '',
  target: '',
  readOnly: false,
  saved: null
})

/** Whether a new row is still empty. Such a row means nothing yet, so it is neither a change nor a mistake. */
const isBlankVariable = ({ name, value, saved }: VariableDraft) => !saved && !name && !value
const isBlankPort = ({ containerPort, hostIp, hostPort, saved }: PortDraft) =>
  !saved && !containerPort && !hostIp && !hostPort
const isBlankMount = ({ source, target, saved }: MountDraft) => !saved && !source && !target

const usedVariables = (draft: ContainerDraft) => draft.env.filter(row => !isBlankVariable(row))
const usedPorts = (ports: readonly PortDraft[]) => ports.filter(row => !isBlankPort(row))
const usedMounts = (draft: ContainerDraft) => draft.mounts.filter(row => !isBlankMount(row))

// What is wrong with it

export type DraftProblem =
  /** Has to be filled in. It is shown once somebody wanted to go on without it. */
  | 'missing'
  | 'variableName'
  | 'variableTwice'
  | 'port'
  | 'address'
  | 'portTwice'
  | 'volumeName'
  | 'hostPath'
  | 'target'
  | 'targetTwice'
  | 'memory'
  | 'cpus'
  | 'retries'

/** By `<row id>.<field>`, and by the name of the field for the limits and the restart policy. */
export type DraftProblems = Record<string, DraftProblem>

const isPort = (text: string) => /^\d{1,5}$/.test(text) && Number(text) >= 1 && Number(text) <= 65_535

const noNetwork = { subnets: [], gateways: [] }
const isAddress = (text: string) =>
  ([4, 6] as const).some(version => fixedAddressProblem(text, version, noNetwork) !== 'not-an-address')

const hostPortOf = ({ protocol, hostIp, hostPort }: PortDraft) => ({
  protocol,
  hostIp: hostIp.trim() || null,
  hostPort: isPort(hostPort) ? Number(hostPort) : null
})

export const portProblems = (ports: readonly PortDraft[]): DraftProblems => {
  const problems: DraftProblems = {}
  const rows = usedPorts(ports)
  rows.forEach((row, index) => {
    if (!row.containerPort) problems[`${row.id}.containerPort`] = 'missing'
    else if (!isPort(row.containerPort)) problems[`${row.id}.containerPort`] = 'port'
    if (row.hostIp.trim() && !isAddress(row.hostIp.trim())) problems[`${row.id}.hostIp`] = 'address'
    if (row.hostPort && !isPort(row.hostPort)) problems[`${row.id}.hostPort`] = 'port'
    else if (rows.slice(0, index).some(other => hostPortsClash(hostPortOf(other), hostPortOf(row))))
      problems[`${row.id}.hostPort`] = 'portTwice'
  })
  return problems
}

const variableProblems = (draft: ContainerDraft): DraftProblems => {
  const problems: DraftProblems = {}
  const names = new Set<string>()
  // Of two with the same name, the one that is easier to change is marked: a name of the image is fixed.
  const order = ({ saved }: VariableDraft) => {
    if (!saved) return 2
    return saved.imageValue === null ? 1 : 0
  }
  for (const { id, name } of usedVariables(draft).toSorted((a, b) => order(a) - order(b))) {
    if (!name) problems[`${id}.name`] = 'missing'
    else if (!environmentNamePattern.test(name)) problems[`${id}.name`] = 'variableName'
    else if (names.has(name)) problems[`${id}.name`] = 'variableTwice'
    names.add(name)
  }
  return problems
}

export const cleanTarget = (target: string) => target.trim().replace(/(.)\/+$/, '$1')

const mountTypeOf = (type: string) => containerMountTypes.find(known => known === type)

const sourceProblem = ({ type, source }: MountDraft): DraftProblem | null => {
  const known = mountTypeOf(type)
  const from = source.trim() || null
  if (!known || known === 'tmpfs' || isMountSource(known, from)) return null
  if (known === 'volume') return 'volumeName'
  return from ? 'hostPath' : 'missing'
}

const mountProblems = (draft: ContainerDraft, keptMounts: readonly string[]): DraftProblems => {
  const problems: DraftProblems = {}
  const targets = new Set(keptMounts.map(cleanTarget))
  for (const row of usedMounts(draft)) {
    const target = cleanTarget(row.target)
    if (!target) problems[`${row.id}.target`] = 'missing'
    else if (!mountTargetPattern.test(target)) problems[`${row.id}.target`] = 'target'
    else if (targets.has(target)) problems[`${row.id}.target`] = 'targetTwice'
    targets.add(target)
    const source = sourceProblem(row)
    if (source) problems[`${row.id}.source`] = source
  }
  return problems
}

const isAmount = (text: string, least: number, most: number) => {
  const amount = Number(text)
  return text.trim() !== '' && amount >= least && amount <= most
}

export const memoryLimitMib = { min: minContainerMemoryBytes / mebibyte, max: Number.MAX_SAFE_INTEGER / mebibyte }
export const cpuLimit = { min: minContainerNanoCpus / nanoCpusPerCpu, max: 1024 }
export const maxRetries = 1_000_000

const amountProblem = (text: string, untouched: string, isValid: boolean, problem: DraftProblem) => {
  if (!text) return 'missing'
  // The engine has taken an amount that nobody touched.
  return text === untouched || isValid ? null : problem
}

const amountProblems = ({ limits, restart }: ContainerDraft, values: ContainerSettingValues): DraftProblems => {
  const saved = limitsDraftOf(values.limits)
  const problems: Record<string, DraftProblem | null> = {}
  if (limits.hasMemory) {
    const isValid = isAmount(limits.memoryMib, memoryLimitMib.min, memoryLimitMib.max)
    problems.memoryMib = amountProblem(limits.memoryMib, saved.memoryMib, isValid, 'memory')
  }
  if (limits.hasCpus) {
    const isValid = isAmount(limits.cpus, cpuLimit.min, values.host.cpus ?? cpuLimit.max)
    problems.cpus = amountProblem(limits.cpus, saved.cpus, isValid, 'cpus')
  }
  if (restart.policy === 'on-failure' && restart.hasRetries) {
    const isValid = Number.isInteger(Number(restart.retries)) && isAmount(restart.retries, 1, maxRetries)
    problems.retries = amountProblem(restart.retries, String(values.restartPolicy.maximumRetries), isValid, 'retries')
  }
  return Object.fromEntries(
    Object.entries(problems).filter((entry): entry is [string, DraftProblem] => entry[1] !== null)
  )
}

export const draftProblems = (draft: ContainerDraft, values: ContainerSettingValues): DraftProblems => ({
  ...variableProblems(draft),
  ...(values.portsRefusal === null && portProblems(draft.ports)),
  ...(values.mountsRefusal === null && mountProblems(draft, values.keptMounts)),
  ...amountProblems(draft, values)
})

// What is different

/** A thing before and after, of which one is null when it is new or gone. */
export type Difference<Item> = { id: string } & (
  { before: Item; after: Item } | { before: Item; after: null } | { before: null; after: Item }
)

/** By name, so that a variable that was taken away and typed again has not changed. The id is its name. */
export const variableDifferences = (
  draft: ContainerDraft,
  values: ContainerSettingValues
): (Difference<string> & { toImage?: boolean })[] => {
  const before = new Map(values.env.map(variable => [variable.name, variable]))
  const wanted = usedVariables(draft)
  const names = new Set(wanted.map(({ name }) => name))
  return [
    ...wanted.flatMap(({ name, value }) => {
      const old = before.get(name)
      if (!old) return { id: name, before: null, after: value }
      if (old.value === value) return []
      return { id: name, before: old.value, after: value, toImage: old.imageValue === value }
    }),
    ...values.env.flatMap(({ name, value, imageValue }) =>
      imageValue === null && !names.has(name) ? { id: name, before: value, after: null } : []
    )
  ]
}

const envChanges = (draft: ContainerDraft, values: ContainerSettingValues): ContainerChanges['env'] => {
  const differences = variableDifferences(draft, values)
  if (differences.length === 0) return undefined
  const set: [name: string, value: string][] = []
  const remove: string[] = []
  // Without a value of its own, the container has the one of the image again.
  for (const { id, after, toImage } of differences) {
    if (after === null || toImage) remove.push(id)
    else set.push([id, after])
  }
  return { set: Object.fromEntries(set), remove }
}

const portInput = (row: PortDraft): ContainerPortInput => ({
  containerPort: Number(row.containerPort),
  protocol: portProtocols.find(known => known === row.protocol) ?? 'tcp',
  hostIp: row.hostIp.trim() || null,
  hostPort: row.hostPort ? Number(row.hostPort) : null
})

/** The ports as they are sent. Only for a draft without problems. */
export const portInputs = (ports: readonly PortDraft[]) => usedPorts(ports).map(portInput)

const mountInput = (row: MountDraft): ContainerMountInput => {
  const type = mountTypeOf(row.type) ?? 'volume'
  return {
    type,
    source: type === 'tmpfs' ? null : row.source.trim() || null,
    target: cleanTarget(row.target),
    readOnly: row.readOnly
  }
}

type Row = { id: string }

/** What is in only one of two lists. A row that was edited is one difference, whatever its place. */
const listDifferences = <Draft extends Row, Input>(
  saved: readonly Draft[],
  wanted: readonly Draft[],
  inputOf: (row: Draft) => Input
): Difference<Input>[] => {
  const gone = saved.map(row => ({ id: row.id, input: inputOf(row) }))
  const added = wanted
    .map(row => ({ id: row.id, input: inputOf(row) }))
    .filter(({ input }) => {
      const same = gone.findIndex(old => JSON.stringify(old.input) === JSON.stringify(input))
      if (same !== -1) gone.splice(same, 1)
      return same === -1
    })
  const changed = added.map(({ id, input }): Difference<Input> => {
    const old = gone.findIndex(row => row.id === id)
    return old === -1 ? { id, before: null, after: input } : { id, before: gone.splice(old, 1)[0].input, after: input }
  })
  return [...changed, ...gone.map(({ id, input }): Difference<Input> => ({ id, before: input, after: null }))]
}

/** Nothing where the container can publish no ports. */
export const portDifferences = (draft: ContainerDraft, values: ContainerSettingValues) =>
  values.portsRefusal === null ? listDifferences(draftOf(values).ports, usedPorts(draft.ports), portInput) : []

/** Nothing where the mounts cannot be changed. */
export const mountDifferences = (draft: ContainerDraft, values: ContainerSettingValues) =>
  values.mountsRefusal === null ? listDifferences(draftOf(values).mounts, usedMounts(draft), mountInput) : []

/** The limits a draft asks for. What the fields still say as they did is the exact amount from before. */
const limitsOf = ({ limits }: ContainerDraft, values: ContainerSettingValues): ContainerSettingValues['limits'] => {
  const shown = limitsDraftOf(values.limits)
  const amountOf = (text: string, was: string, saved: number | null, unit: number) =>
    text === was ? saved : Math.round(Number(text) * unit)
  return {
    memoryBytes: limits.hasMemory
      ? amountOf(limits.memoryMib, shown.memoryMib, values.limits.memoryBytes, mebibyte)
      : null,
    nanoCpus: limits.hasCpus ? amountOf(limits.cpus, shown.cpus, values.limits.nanoCpus, nanoCpusPerCpu) : null
  }
}

/** The number of tries counts only after a failure, and 0 means that there is no end. */
const restartOf = ({ policy, hasRetries, retries }: RestartDraft) => ({
  name: policy,
  maximumRetries: policy === 'on-failure' && hasRetries ? Number(retries) : 0
})

/** The restart policy before and after, or null when it is the same. */
export const restartDifference = (draft: ContainerDraft, values: ContainerSettingValues) => {
  const before = restartOf(restartDraftOf(values.restartPolicy))
  const after = restartOf(draft.restart)
  return before.name === after.name && before.maximumRetries === after.maximumRetries ? null : { before, after }
}

/** The limits before and after, or null when they are the same. */
export const limitsDifference = (draft: ContainerDraft, values: ContainerSettingValues) => {
  const before = values.limits
  const after = limitsOf(draft, values)
  return before.memoryBytes === after.memoryBytes && before.nanoCpus === after.nanoCpus ? null : { before, after }
}

/** Only what somebody changed. Ports and mounts are complete lists. Only for a draft without problems. */
export const changesOf = (draft: ContainerDraft, values: ContainerSettingValues): ContainerChanges => {
  const changes: ContainerChanges = {}
  const env = envChanges(draft, values)
  if (env) changes.env = env
  if (portDifferences(draft, values).length > 0) changes.ports = portInputs(draft.ports)
  if (mountDifferences(draft, values).length > 0) changes.mounts = usedMounts(draft).map(mountInput)
  const limits = limitsDifference(draft, values)
  if (limits) changes.limits = limits.after
  const restart = restartDifference(draft, values)
  const name = restartPolicyNames.find(known => known === restart?.after.name)
  if (restart && name) changes.restartPolicy = { name, maximumRetries: restart.after.maximumRetries }
  return changes
}
