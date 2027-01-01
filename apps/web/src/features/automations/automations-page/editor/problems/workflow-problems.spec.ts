import { expect, it } from 'vitest'
import { defaultAlwaysStep, defaultConditionStep, defaultMachinesStep, defaultStep } from '../builder-utils'
import { blockingProblems, collectWorkflowProblems, type ProblemWords } from './workflow-problems'
import type { AutomationStepForm } from '../step-form'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { AutomationDefinition, WorkflowInputDeclaration } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const words: ProblemWords = {
  missingField: (_, field) => `missing ${field}`,
  missingPart: part => `empty ${part}`,
  reference: ({ reference }) => `reference ${reference}`,
  unsupported: type => `not on ${type}`,
  refused: permissions => `refused ${permissions.join()}`,
  unavailable: ({ reason }) => `unavailable ${reason}`,
  gone: label => `gone ${label}`,
  undecided: () => 'undecided',
  run: (workflow, { field, why }) => `${workflow} ${field} ${why}`,
  question: (_, field) => `asks ${field}`
}

const command = (uses: string, more: Partial<WorkflowCommand> = {}): WorkflowCommand => ({
  uses,
  label: uses,
  description: '',
  requiredPermissions: [],
  administratorOnly: false,
  needs: [],
  inputSchema: {},
  outputs: [],
  editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] },
  ...more
})
const tap = command('android.tap', { needs: ['android'] })
const backup = command('rebroid.backup.create', { unavailable: { reason: 'administrator', detail: '' } })

const problemsOf = (
  steps: AutomationStepForm[],
  type: WorkflowMachineType | null,
  more: Partial<Parameters<typeof collectWorkflowProblems>[0]> = {}
) =>
  collectWorkflowProblems(
    {
      steps,
      type,
      definition: null,
      commandByUses: new Map([tap, backup].map(item => [item.uses, item])),
      refused: [],
      referenceIssues: new Map(),
      ...more
    },
    words
  )
const textsOf = (...input: Parameters<typeof problemsOf>) => problemsOf(...input).map(({ text }) => text)

it('takes the type of the block for the steps on its machines, and the workflow’s for the others', () => {
  const block = {
    ...defaultMachinesStep('android'),
    on: [{ kind: 'device' as const, id: 'one' }],
    steps: [defaultStep(tap.uses)]
  }
  expect(textsOf([block], null)).toEqual([])
  expect(textsOf([defaultStep(tap.uses), block], null)).toEqual(['not on null'])
  expect(textsOf([{ ...block, machineType: 'virtual-machine' }], 'android')).toEqual(['not on virtual-machine'])
})

it('names every part of a block that is still empty', () => {
  expect(textsOf([defaultMachinesStep('android'), { ...defaultConditionStep(), thenSteps: [] }], null)).toEqual([
    'empty machines',
    'empty steps',
    'empty then'
  ])
  expect(textsOf([], null)).toEqual(['empty workflow'])
  // It is left out of the workflow until it has a step.
  expect(textsOf([defaultAlwaysStep()], null)).toEqual([])
})

it('keeps the workflow from being saved for what the account cannot use, and not for an object that is gone', () => {
  const step = defaultStep(backup.uses)
  const problems = problemsOf([step], null, { gone: [{ stepKey: step.clientKey, field: 'backup', label: 'Old' }] })
  expect(problems.map(({ text }) => text)).toEqual(['unavailable administrator', 'gone Old'])
  expect(blockingProblems(problems).map(({ text }) => text)).toEqual(['unavailable administrator'])
})

it('asks for the APK or for the app, whichever the step installs', () => {
  const install = command('android.installApk', { needs: ['android'] })
  const withInput = (input: unknown) =>
    textsOf([{ ...defaultStep(install.uses), withJson: JSON.stringify(input) }], 'android', {
      commandByUses: new Map([[install.uses, install]])
    })
  expect(withInput({ apkId: '' })).toEqual(['missing apkId'])
  expect(withInput({ newestOf: '' })).toEqual(['missing newestOf'])
  expect(withInput({ newestOf: 'com.example.app' })).toEqual([])
})

it('asks for what the chosen workflow needs', () => {
  const run = command('workflow.run')
  const runs = {
    machineType: 'virtual-machine' as const,
    inputs: [{ key: 'branch', type: 'text' as const, required: true as const }]
  }
  const withInput = (input: object, inputs?: WorkflowInputDeclaration[]) =>
    textsOf([{ ...defaultStep(run.uses), withJson: JSON.stringify(input) }], null, {
      commandByUses: new Map([[run.uses, run]]),
      runnable: new Map([['tests', { name: 'Tests', runs }]]),
      inputs
    })
  const workflow = { id: 'tests' }
  expect(withInput({ workflow })).toEqual(['Tests machine noMachine', 'Tests inputs.branch inputMissing'])
  expect(withInput({ workflow, machine: { kind: 'device', id: 'phone' }, inputs: { branch: 'main' } })).toEqual([
    'Tests machine otherMachine'
  ])
  // Only the run knows what it gets.
  expect(withInput({ workflow: { $input: 'which' } }, [{ key: 'which', type: 'resource', kind: 'workflow' }])).toEqual(
    []
  )
})

it('says what only the server knows at the step that it is about', () => {
  const block = {
    ...defaultMachinesStep('android'),
    on: [{ kind: 'device' as const, id: 'one' }],
    steps: [{ ...defaultStep(tap.uses), id: 'tap' }]
  }
  const checked = [
    { stepId: 'tap', field: 'x', message: 'Too far' },
    { stepId: null, field: null, message: 'Too long' }
  ]
  expect(
    problemsOf([block], null, { checked, definition: {} as AutomationDefinition }).map(({ stepKey, field, text }) => [
      stepKey,
      field,
      text
    ])
  ).toEqual([
    [null, undefined, 'Too long'],
    [block.steps[0].clientKey, 'x', 'Too far']
  ])
})
