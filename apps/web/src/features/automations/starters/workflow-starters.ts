import { AUTOMATION_API_VERSION, AUTOMATION_KIND } from '@rebroid/core/automation/definition'
import { withAfterRun } from '@rebroid/core/automation/end-settings'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'
import type { AutomationDefinition, AutomationDefinitionStep } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

export const starterIds = ['backup', 'snapshot', 'updateContainer', 'testBuild', 'freshMachine', 'cleanImages'] as const
export type StarterId = (typeof starterIds)[number]

/** A common job as an ordinary workflow, with the values that only its author knows left open. */
export type WorkflowStarter = {
  id: StarterId
  definition: AutomationDefinition
  questions: readonly { stepId: string; field: string }[]
  /** It is meant to run by itself, so setting it up ends with when. */
  asksWhen: boolean
}

/** What a starter needs, so that only those are offered that could work. */
export const starterNeeds: Record<
  StarterId,
  { machineType?: WorkflowMachineType; uses: string; rule: AssistantRuleId }
> = {
  backup: { uses: 'rebroid.backup.create', rule: 'admin.backup' },
  snapshot: { uses: 'machine.createSnapshot', machineType: 'virtual-machine', rule: 'vm.snapshot' },
  updateContainer: { uses: 'rebroid.docker.updateContainer', rule: 'docker.update' },
  testBuild: { uses: 'android.installApk', machineType: 'android', rule: 'android.apps' },
  freshMachine: { uses: 'rebroid.vm.createFromTemplate', machineType: 'virtual-machine', rule: 'vm.create' },
  cleanImages: { uses: 'rebroid.docker.removeImage', rule: 'docker.remove' }
}

/** The texts that a starter puts into the workflow, which then belong to the person. */
export type StarterText = {
  title: (id: StarterId) => string
  step: (
    key:
      | 'backup'
      | 'backups'
      | 'oldBackups'
      | 'eachMachine'
      | 'snapshot'
      | 'snapshots'
      | 'oldSnapshots'
      | 'update'
      | 'eachDevice'
      | 'install'
      | 'open'
      | 'create'
      | 'onNewMachine'
      | 'running'
      | 'unusedImages'
      | 'eachImage'
  ) => string
}

const result = (stepId: string, outputKey: string) => ({ source: 'stepOutput' as const, stepId, outputKey })
const bound = (stepId: string, outputKey: string) => ({ $ref: result(stepId, outputKey) })

type Parts = Omit<WorkflowStarter, 'id' | 'definition'> & { steps: AutomationDefinitionStep[] }

const parts: Record<StarterId, (text: StarterText) => Parts> = {
  backup: ({ step }) => ({
    steps: [
      {
        id: 'backup',
        name: step('backup'),
        uses: 'rebroid.backup.create',
        with: { includeUploads: true, label: 'nightly' },
        keep: true
      },
      { id: 'backups', name: step('backups'), uses: 'rebroid.backup.list', with: {} },
      {
        id: 'old-backups',
        name: step('oldBackups'),
        type: 'repeat',
        // Only its own: a backup that somebody made by hand has no label. The list starts with the newest.
        forEach: {
          items: result('backups', 'files'),
          where: [{ key: 'label', operator: 'equals', value: 'nightly' }],
          skip: 7
        },
        maxIterations: 100,
        steps: [{ id: 'delete-backup', uses: 'rebroid.backup.delete', with: { backup: bound('old-backups', 'item') } }]
      }
    ],
    questions: [],
    asksWhen: true
  }),
  snapshot: ({ step }) => ({
    steps: [
      {
        id: 'machines',
        name: step('eachMachine'),
        type: 'machines',
        machineType: 'virtual-machine',
        on: [],
        steps: [
          {
            id: 'snapshot',
            name: step('snapshot'),
            uses: 'machine.createSnapshot',
            with: { name: { $text: 'nightly-{run.date}' } }
          },
          {
            id: 'snapshots',
            name: step('snapshots'),
            uses: 'rebroid.vm.listSnapshots',
            with: { machine: { $ref: { source: 'runContext', key: 'target' } } }
          },
          {
            id: 'old-snapshots',
            name: step('oldSnapshots'),
            type: 'repeat',
            // Only its own: a snapshot that somebody took by hand stays.
            forEach: {
              items: result('snapshots', 'items'),
              where: [{ key: 'name', operator: 'contains', value: 'nightly-' }],
              skip: 5
            },
            maxIterations: 100,
            steps: [
              {
                id: 'delete-snapshot',
                uses: 'machine.deleteSnapshot',
                with: { name: bound('old-snapshots', 'item.name') }
              }
            ]
          }
        ]
      }
    ],
    questions: [{ stepId: 'machines', field: 'on' }],
    asksWhen: true
  }),
  updateContainer: ({ step }) => ({
    steps: [{ id: 'update', name: step('update'), uses: 'rebroid.docker.updateContainer', with: {} }],
    questions: [{ stepId: 'update', field: 'container' }],
    asksWhen: true
  }),
  testBuild: ({ step }) => ({
    steps: [
      {
        id: 'devices',
        name: step('eachDevice'),
        type: 'machines',
        machineType: 'android',
        on: [],
        startIfNeeded: true,
        steps: [
          { id: 'install', name: step('install'), uses: 'android.installApk', with: { newestOf: '' } },
          {
            id: 'open',
            name: step('open'),
            uses: 'android.launchPackage',
            with: { packageName: bound('install', 'packageName') }
          }
        ]
      }
    ],
    questions: [{ stepId: 'devices', field: 'on' }],
    asksWhen: false
  }),
  freshMachine: ({ step }) => ({
    steps: [
      { id: 'create', name: step('create'), uses: 'rebroid.vm.createFromTemplate', with: { start: true } },
      {
        id: 'on-new-machine',
        name: step('onNewMachine'),
        type: 'machines',
        machineType: 'virtual-machine',
        on: result('create', 'machine'),
        steps: [{ id: 'running', name: step('running'), uses: 'machine.waitForState', with: { state: 'running' } }]
      }
    ],
    questions: [{ stepId: 'create', field: 'template' }],
    asksWhen: false
  }),
  cleanImages: ({ step }) => ({
    steps: [
      { id: 'images', name: step('unusedImages'), uses: 'rebroid.docker.listImages', with: { used: false } },
      {
        id: 'each-image',
        name: step('eachImage'),
        type: 'repeat',
        forEach: { items: result('images', 'items') },
        maxIterations: 500,
        steps: [
          {
            id: 'remove-image',
            uses: 'rebroid.docker.removeImage',
            with: { image: bound('each-image', 'item') },
            // A container can have started to use it in the meantime.
            onFailure: 'continue'
          }
        ]
      }
    ],
    questions: [],
    asksWhen: true
  })
}

export const workflowStarter = (id: StarterId, text: StarterText): WorkflowStarter => {
  const { steps, ...questions } = parts[id](text)
  const definition: AutomationDefinition = {
    apiVersion: AUTOMATION_API_VERSION,
    kind: AUTOMATION_KIND,
    metadata: { name: text.title(id) },
    spec: { inputs: [], steps }
  }
  return {
    id,
    definition: id === 'freshMachine' ? withAfterRun(definition, 'create', 'delete') : definition,
    ...questions
  }
}

export const isStarterId = (value: unknown): value is StarterId => starterIds.some(id => id === value)
