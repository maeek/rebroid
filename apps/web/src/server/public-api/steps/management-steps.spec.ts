import { readFileSync } from 'node:fs'
import path from 'node:path'
import { renamedSteps } from '@rebroid/core/automation/definition-upgrade'
import * as prettier from 'prettier'
import { describe, expect, it } from 'vitest'
import { tools } from '@/server/mcp/tools'
import { assistantRule } from '@/shared/model/settings/assistant-rules'
import { namedActions, type JsonSchema } from '../named-actions'
import { actionsFile } from './actions-file'
import { managementSteps, type ManagementStep } from './management-steps'
import { isObject, resolveIn, scalarType, shapeOf, type Resolve } from './schema-nodes'
import { looksLikeId, looksSecret, type StepField } from './step-fields'
import type { ManagementField } from '@rebroid/core/automation/management/action'

const steps = [...managementSteps.values()]
const core = path.resolve(import.meta.dirname, '../../../../../../packages/core/src/automation/management')

/** Fields of the whole step, those inside objects as well. */
const allFields = (fields: Readonly<Record<string, ManagementField>>, prefix = ''): [string, ManagementField][] =>
  Object.entries(fields).flatMap(([name, field]): [string, ManagementField][] => [
    [prefix + name, field],
    ...(field.type === 'object' ? allFields(field.fields, `${prefix}${name}.`) : [])
  ])

/**
 * Fields that hold more than a form of plain values, lists and rows can. The editor has a form of its own for each, or
 * shows it as YAML. Add one only after deciding which of the two it gets.
 */
const largeFields: readonly string[] = [
  'rebroid.vm.create recipe.disk',
  'rebroid.vm.create recipe.cdrom',
  'rebroid.vm.createTemplate recipe.disk',
  'rebroid.vm.createTemplate recipe.cdrom',
  'rebroid.vm.updateTemplate recipe.disk',
  'rebroid.vm.updateTemplate recipe.cdrom',
  'rebroid.vm.delete disks',
  'rebroid.vm.updateHardware devices',
  'rebroid.vm.updateTuning vcpuPins',
  'rebroid.vm.updateTuning iothreadPins',
  'rebroid.vm.updateTuning interfaces',
  'rebroid.vm.updateTuning disks',
  'rebroid.hostNetwork.update settings.ips',
  'rebroid.hostNetwork.update settings.dns.hosts',
  'rebroid.hostNetwork.update settings.portGroups',
  'rebroid.schedule.create target',
  'rebroid.schedule.update target',
  'rebroid.webhook.addListener target',
  'rebroid.webhook.updateListener target',
  'rebroid.shortcut.create target',
  'rebroid.shortcut.update settings.target'
]

const isPlainValue = (node: JsonSchema, resolve: Resolve) => scalarType(shapeOf(node, resolve).branches) !== undefined

const isRow = ({ properties }: JsonSchema, resolve: Resolve) =>
  Object.values(properties ?? {}).every(node => isPlainValue(resolve(node), resolve))

/** Whether the generated form can draw a list or a record: of plain values, or of rows of them. */
const isDrawable = (node: JsonSchema, resolve: Resolve): boolean => {
  const { branches } = shapeOf(node, resolve)
  if (branches.length !== 1) return false
  const [{ type, items, additionalProperties }] = branches
  const inside = type === 'array' ? items : additionalProperties
  if (typeof inside !== 'object' || Array.isArray(inside)) return false
  const entry = resolve(inside)
  if (isPlainValue(entry, resolve)) return true
  const { branches: forms } = shapeOf(entry, resolve)
  return type === 'array' && forms.length === 1 && isObject(forms[0]) && isRow(forms[0], resolve)
}

const undrawable = (fields: readonly StepField[], resolve: Resolve, prefix: string): string[] =>
  fields.flatMap(({ name, facts, schema, fields: inner }) => {
    if (inner) return undrawable(inner, resolve, `${prefix}${name}.`)
    const isOpen = facts.type === 'union' || facts.type === 'list' || facts.type === 'record'
    return isOpen && !isDrawable(schema, resolve) ? [prefix + name] : []
  })

/** What the entries of lists ask for, as `steps.field`. Nobody says what a field in there names. */
const listColumns = (fields: readonly StepField[], resolve: Resolve, prefix: string): string[] =>
  fields.flatMap(({ name, facts, schema, fields: inner }) => {
    if (inner) return listColumns(inner, resolve, `${prefix}${name}.`)
    if (facts.type !== 'list') return []
    return shapeOf(schema, resolve)
      .branches.flatMap(({ items }) => shapeOf(resolve(items as JsonSchema), resolve).branches)
      .flatMap(({ properties }) => Object.keys(properties ?? {}))
      .map(column => `${prefix}${name}.${column}`)
  })

const namesFile = path.join(import.meta.dirname, 'step-names.txt')

/** Names whose old form `definition-upgrade.ts` replaces when it reads a workflow, such as `rebroid.vm.get > title`. */
const upgradedNames: readonly string[] = []

type Names = ReadonlyMap<string, ReadonlySet<string>>

/** What a saved workflow can name: the steps, their fields and, after `>`, their outputs. */
const namesOfSteps: Names = new Map(
  steps.map(({ facts }) => [
    facts.uses,
    new Set([...allFields(facts.fields).map(([name]) => name), ...facts.outputs.map(({ key }) => `>${key}`)])
  ])
)

const readNames = (text: string): Names =>
  new Map(
    text
      .split('\n')
      .filter(Boolean)
      .map(line => {
        const [uses, ...names] = line.split(' ')
        return [uses, new Set(names)]
      })
  )

const writeNames = (names: Names) =>
  `${[...names]
    .map(([uses, parts]) => [uses, ...[...parts].toSorted()].join(' '))
    .toSorted()
    .join('\n')}\n`

/** What a workflow has for each tool of an assistant, or why it has nothing. */
const counterpartOfTool: Readonly<Record<string, { step: string } | { not: string }>> = {
  act: { step: 'the steps on the machine of the workflow or of a block' },
  act_irreversibly: { step: 'the same steps' },
  run_workflow: { step: 'workflow.run' },
  list_workflows: { step: 'rebroid.workflow.listRuns and the picker of workflow.run' },
  read: { step: 'the actions that read' },
  manage: { step: 'the actions that change' },
  manage_irreversibly: { step: 'the actions that can lose data' },
  look: { step: 'screen.capture' },
  get_run: { not: 'workflow.run waits for its run.' },
  cancel_run: { not: 'Canceling a run cancels what workflow.run started.' },
  list_machines: { not: 'The editor has a picker.' },
  list_steps: { not: 'The editor lists the steps.' },
  list_actions: { not: 'The editor lists the steps.' },
  save_workflow: { not: 'It would write workflows that nobody reviews.' }
}

describe('the actions as steps of a workflow', () => {
  it('do what every tool of an assistant does, or say why not', () => {
    expect(tools.map(({ name }) => name).toSorted()).toEqual(Object.keys(counterpartOfTool).toSorted())
  })

  // With this file the orchestrator and the editor know a new action without anybody writing it there.
  it('are in the file of core', async () => {
    const text = await prettier.format(actionsFile(steps), { parser: 'typescript' })
    await expect(text).toMatchFileSnapshot(path.join(core, 'actions.generated.ts'))
  })

  // An id without a kind, an operation without an end, a secret as plain text and a name twice are all found here.
  it('say everything that a workflow needs to know', () => {
    expect(steps.flatMap(({ facts, problems }) => problems.map(problem => `${facts.uses}: ${problem}`))).toEqual([])
  })

  it('are all actions but those with a reason', () => {
    const without = namedActions.filter(({ name }) => !managementSteps.has(`rebroid.${name}`)).map(({ name }) => name)
    expect(without.toSorted()).toMatchInlineSnapshot(`
      [
        "android.createFileDownload",
        "android.createFileReplacement",
        "android.createFileUpload",
        "apk.createUpload",
        "egressGateway.getAttachPlan",
        "egressGateway.listCandidates",
        "host.create",
        "host.createEnrolment",
        "phone.add",
        "phone.checkAddress",
        "phone.enterCode",
        "phone.instructions",
        "phone.listCandidates",
        "phone.pair",
        "phone.verify",
        "platform.setFeatures",
        "vm.getCreateOptions",
        "vm.getHardwareOptions",
        "vm.getRemovalPlan",
        "vm.planImport",
        "vm.previewHardware",
        "vm.previewXml",
        "webhook.create",
        "webhook.replaceUrl",
      ]
    `)
  })

  it('never offer an action that answers with a secret', () => {
    expect(steps.filter(({ action }) => action.secret).map(({ facts }) => facts.uses)).toEqual([])
  })

  it('remove what they create with a step that exists and takes it', () => {
    const wrong = steps.flatMap(({ facts: { uses, creates, outputs } }) => {
      if (!creates) return []
      const kind = outputs.find(({ key }) => key === creates.output)?.kind
      if (!kind) return [`${uses} has no output ${creates.output}.`]
      if (!creates.undo) return []
      const { field, with: input } = creates.undo
      const undo = managementSteps.get(creates.undo.uses)?.facts.fields
      const taken = undo?.[field]
      if (taken?.type !== 'resource' || taken.kind !== kind) return [`${uses} cannot be removed by ${field}.`]
      const missing = Object.entries(undo ?? {}).filter(
        ([name, { required }]) => required && name !== field && !(name in input)
      )
      const unknown = Object.keys(input).filter(name => !(name in (undo ?? {})))
      return [...missing.map(([name]) => name), ...unknown].map(name => `${uses}: ${name} is wrong in undo.`)
    })
    expect(wrong).toEqual([])
  })

  it('have only fields that the editor has a form for', () => {
    const large = steps.flatMap(({ fields, schema, facts }) => undrawable(fields, resolveIn(schema), `${facts.uses} `))
    expect(large).toEqual(largeFields)
  })

  // People would type the id by hand, and the workflow would keep the secret as plain text. These name parts of the machine.
  it('ask for no id and no secret in the entries of a list', () => {
    const columns = steps.flatMap(({ fields, schema, facts }) =>
      listColumns(fields, resolveIn(schema), `${facts.uses} `)
    )
    const asked = columns.filter(at => {
      const column = at.slice(at.lastIndexOf('.') + 1)
      return looksLikeId.test(column) || looksSecret.test(column)
    })
    expect(asked).toEqual(['rebroid.vm.updateHardware devices.id', 'rebroid.vm.updateTuning iothreadPins.id'])
  })

  it('have a rule of the administrator', () => {
    for (const { action } of steps) expect(assistantRule(action.rule).id, action.name).toBe(action.rule)
  })

  // Saved workflows use these names. A name that no release has had yet can be deleted from the file.
  it('keep the names that saved workflows use', async () => {
    const known = readNames(readFileSync(namesFile, 'utf8'))
    const lost = [...known].flatMap(([uses, names]) => {
      if (renamedSteps.has(uses)) return []
      const now = namesOfSteps.get(uses)
      if (!now) return [uses]
      return [...names].filter(name => !now.has(name)).map(name => `${uses} ${name}`)
    })
    expect(lost.filter(name => !upgradedNames.includes(name))).toEqual([])
    const all = new Map(
      [...namesOfSteps].map(([uses, names]) => [uses, names.union(known.get(uses) ?? new Set<string>())])
    )
    await expect(writeNames(all)).toMatchFileSnapshot(namesFile)
  })
})
