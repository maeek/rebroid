'use client'

import { useMemo, useState } from 'react'
import { summaryOutput } from '@rebroid/core/automation/command-registry'
import { machineInputs } from '@rebroid/core/automation/workflow-inputs'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { getAutomationActionDefinitions } from '../actions/action-registry'
import { RunWorkflowOnDevice } from '../shared/run-workflow-on-device'
import { WorkflowStepsEditor } from '../steps/canvas/workflow-steps-editor'
import { collectStepReferenceIssues } from '../steps/shared/automation-step-reference-issues'
import { WorkflowProblemsContext } from '../steps/shared/workflow-problems-context'
import { AutomationDetailsSection } from './automation-details-section'
import { AutomationEditorActions } from './automation-editor-actions'
import { AutomationYamlEditorSection } from './automation-yaml-editor-section'
import { defaultForm, defaultStep, firstWorkflowAction, type AutomationFormState } from './builder-utils'
import { useEditorProblems } from './problems/use-editor-problems'
import { useWorkflowProblems } from './problems/use-workflow-problems'
import { unsupportedStepsFor } from './unsupported-steps'
import { useAutomationEditorHistory } from './use-automation-editor-history'
import { useAutomationEditorSelection } from './use-automation-editor-selection'
import { WorkflowEditorWorkspace } from './workflow-editor-workspace'
import { WorkflowInputsProvider } from './workflow-input-settings'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities'

const commandLabels: Record<string, string> = {
  'android.viewerCommand': 'Viewer command',
  'flow.wait': 'Wait',
  'debug.log': 'Log message'
}

const previewNeeds = (uses: string): TargetCapability[] => {
  if (uses.startsWith('machine.')) return ['state']
  if (uses.startsWith('mouse.') || uses.startsWith('keyboard.')) return ['desktop-input']
  return uses === 'flow.wait' || uses === 'debug.log' ? [] : ['android']
}

const previewCommands: WorkflowCommand[] = getAutomationActionDefinitions().map(action => ({
  uses: action.uses,
  label: commandLabels[action.uses] ?? action.label ?? action.uses,
  description: action.description ?? '',
  requiredPermissions: [],
  administratorOnly: false,
  needs: previewNeeds(action.uses),
  inputSchema:
    action.uses === 'debug.log' ? { type: 'object', properties: { message: { type: 'string' } } } : { type: 'object' },
  outputs: [summaryOutput],
  editor: {
    inputDefaults: action.defaultInput(),
    inputFieldOrder: action.uses === 'debug.log' ? ['message'] : [],
    yamlSnippetFields: []
  }
}))

const previewCommandByUses = new Map(previewCommands.map(command => [command.uses, command]))

const noop = () => undefined

export const WorkflowEditorPreview = ({
  creating = false,
  canDraftFromPrompt = false,
  long = false,
  unsupportedStep = false,
  type: initialType = 'android'
}: {
  creating?: boolean
  canDraftFromPrompt?: boolean
  long?: boolean
  unsupportedStep?: boolean
  type?: WorkflowMachineType
}) => {
  const t = useTranslations('automationEditor.page')
  const router = useRouter()
  const [initialForm] = useState<AutomationFormState>(() =>
    creating
      ? defaultForm(firstWorkflowAction(previewCommands, initialType), t('newWorkflow'), initialType)
      : {
          ...defaultForm(),
          id: 'preview-workflow',
          name: 'Daily inventory check',
          steps: [
            defaultStep('android.viewerCommand', 1, 'wake'),
            { ...defaultStep('flow.wait', 2, 'wait'), id: 'wait' },
            { ...defaultStep('debug.log', 3, 'log'), id: 'log' },
            ...(unsupportedStep ? [defaultStep('machine.start', 4, 'start')] : []),
            ...(long
              ? Array.from({ length: 24 }, (_, index) => defaultStep('flow.wait', index + 4, `wait-${index + 4}`))
              : [])
          ]
        }
  )
  const history = useAutomationEditorHistory(initialForm)
  const { form, yamlOpen, yamlDraft, visualYaml, commitEditorChange, changeEditorView } = history
  const type = machineInputs(form.inputs)[0]?.type ?? null
  const referenceIssues = useMemo(
    () => collectStepReferenceIssues(form.steps, previewCommands, form.inputs, type),
    [form.steps, form.inputs, type]
  )
  const problems = useWorkflowProblems(
    {
      steps: form.steps,
      inputs: form.inputs,
      type,
      definition: history.visualDefinition,
      commandByUses: previewCommandByUses,
      refused: [],
      referenceIssues
    },
    null
  )
  const updateForm = (patch: Partial<AutomationFormState>) =>
    commitEditorChange(snapshot => ({ ...snapshot, form: { ...snapshot.form, ...patch } }))
  const workflowId = form.id
  const selection = useAutomationEditorSelection(form.steps)
  const todo = useEditorProblems(problems, {
    isPhone: false,
    startsOpen: false,
    select: selection.setSelectedStepKey
  })
  const toggleYaml = () =>
    changeEditorView(snapshot => ({ ...snapshot, yamlOpen: !snapshot.yamlOpen, yamlDraft: visualYaml ?? '' }))
  return (
    <WorkflowEditorWorkspace
      title={form.name.trim() || t('newWorkflow')}
      type={type}
      onRename={name => updateForm({ name })}
      runAction={workflowId ? <RunWorkflowOnDevice workflow={{ id: workflowId, name: form.name }} /> : undefined}
      actions={
        <AutomationEditorActions
          details={
            <AutomationDetailsSection
              form={form}
              onChange={updateForm}
            />
          }
          busy={false}
          canSaveOrExport={yamlOpen || (todo.blocking.length === 0 && visualYaml !== null)}
          canDraftFromPrompt={canDraftFromPrompt}
          canDelete={!creating}
          yamlOpen={yamlOpen}
          problemCount={yamlOpen ? 0 : todo.blocking.length}
          onSave={noop}
          onDelete={noop}
          onDraftFromPrompt={noop}
          onRunHistory={workflowId ? () => router.push(workflowTraceHref(workflowId)) : undefined}
          onImport={noop}
          onExport={noop}
          onToggleYaml={toggleYaml}
        />
      }
      yamlOpen={yamlOpen}
      history={history}
      onToggleYaml={toggleYaml}
    >
      {yamlOpen ? (
        <AutomationYamlEditorSection
          yaml={yamlDraft}
          commands={previewCommands}
          onYamlChange={yaml => commitEditorChange(snapshot => ({ ...snapshot, yamlDraft: yaml }))}
        />
      ) : (
        <WorkflowInputsProvider
          inputs={form.inputs}
          changeType={{
            types: ['android', 'virtual-machine', 'container-workspace'],
            unsupportedOn: next => unsupportedStepsFor(next, form.steps, previewCommands),
            starts: {
              schedules: { device: creating ? 0 : 1, 'virtual-machine': 0, 'container-workspace': 0, container: 0 },
              listeners: { device: creating ? 0 : 1, 'virtual-machine': 0, 'container-workspace': 0, container: 0 }
            },
            onChange: history.changeMachineType
          }}
          changes={history.secretChanges}
          configured={[]}
          onInputs={history.editInputs}
          groupEditorChanges={history.groupEditorChanges}
        >
          <WorkflowProblemsContext value={todo.context}>
            <WorkflowStepsEditor
              steps={form.steps}
              commands={previewCommands}
              selectedStepKey={selection.selectedStepKey}
              yamlStepKey={selection.yamlStepKey}
              onSelectStep={selection.setSelectedStepKey}
              onYamlStepKeyChange={selection.setYamlStepKey}
              onChange={steps => updateForm({ steps })}
              onStepChange={(index, step) =>
                updateForm({ steps: form.steps.map((item, i) => (i === index ? step : item)) })
              }
            />
          </WorkflowProblemsContext>
        </WorkflowInputsProvider>
      )}
    </WorkflowEditorWorkspace>
  )
}
