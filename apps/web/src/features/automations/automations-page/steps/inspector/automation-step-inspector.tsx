'use client'

import { useCallback, useContext, useMemo, useState, type ReactNode, type Ref } from 'react'
import {
  IconAdjustmentsHorizontal,
  IconBraces,
  IconFileCode,
  IconHistory,
  IconPlayerPlay,
  IconPlugConnected
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { TabsList, TabsPanel, TabsRoot, TabsTrigger } from '@/components/ui/tabs'
import { useValueChange } from '@/hooks/use-value-change'
import { cn } from '@/lib/utils'
import { getActionUiStateFromInput, getDefaultActionInput } from '../../actions/action-registry'
import { canLoseData } from '../../editor/problems/use-data-loss'
import { CanvasPanel } from '../canvas/canvas-panel'
import { AutomationStepIcon } from '../catalog/automation-command-catalog'
import { stepGroupForStep, stepGroupToneClassName } from '../catalog/step-groups'
import { AutomationStepBlockSettingsEditor } from '../editors/automation-step-block-settings-editor'
import { AutomationStepEditor } from '../editors/automation-step-editor'
import { AutomationStepOutcomesEditor } from '../editors/automation-step-outcomes-editor'
import { AutomationStepYamlEditor } from '../editors/automation-step-yaml-editor'
import { StepLastRunDetails } from '../run-status/workflow-last-run'
import { createdMachine } from '../shared/automation-step-create'
import { collectStepReferenceOptions } from '../shared/automation-step-reference-options'
import { useStepText } from '../shared/automation-step-utils'
import { DataLossMark } from '../shared/data-loss-mark'
import { placeOf } from '../shared/step-values'
import { StepSurroundingsContext, WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { WorkflowProblemsContext } from '../shared/workflow-problems-context'
import { formJumpTargets, visitSteps } from '../tree/automation-step-tree'
import { AfterRunSetting } from './after-run-setting'
import { AutomationStepInspectorHeader } from './automation-step-inspector-header'
import { AutomationStepOutputs } from './automation-step-outputs'
import { StepActionsMenu, type StepMenuActions } from './step-actions-menu'
import { StepNameField } from './step-name-field'
import { StepProblems } from './step-problems'
import { TryStep } from './try-step'
import { useFieldFocus } from './use-field-focus'
import { useMediaQuery } from './use-media-query'
import { WrittenStepNote } from './written-step-note'
import type { AutomationActionStepForm, AutomationStepForm } from '../../editor/step-form'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'

type InspectorTab = 'settings' | 'output' | 'last-run'

type StepProps = {
  rootSteps: AutomationStepForm[]
  commands: WorkflowCommand[]
  commandByUses: Map<string, WorkflowCommand>
  /** Whether the account may run this one step to see what it does. */
  canTry: boolean
  yamlStepKey: string | null
  onYamlStepKeyChange: (clientKey: string | null) => void
  onChange: (step: AutomationStepForm) => void
  /** Puts a block after the step that runs on the machine which the step creates. */
  onUseMachine: () => void
  onSelectStep: (stepKey: string) => void
  /** Move, duplicate and delete: the only way to reach them on touch screens, which hide the card toolbar. */
  stepActions?: StepMenuActions
}

/**
 * Edits what is selected on the canvas: a step, or the Start node with how the workflow starts and its inputs. On xl it
 * is the right-hand floating panel; on smaller screens it opens in a drawer.
 */
export function AutomationStepInspector({
  step,
  startSelected,
  startContent,
  mobileOpen,
  returnFocus,
  onClose,
  onDismiss,
  panelRef,
  ...stepProps
}: StepProps & {
  step: AutomationStepForm | null
  startSelected: boolean
  /** Starts, inputs and workflow-wide notices, shown when the Start node is selected. */
  startContent: ReactNode
  mobileOpen: boolean
  returnFocus: () => HTMLElement | null
  /** Closes the mobile drawer. */
  onClose: () => void
  /** Closes the desktop panel by clearing the selection. */
  onDismiss: () => void
  panelRef?: Ref<HTMLElement>
}) {
  const t = useTranslations('automationSteps.inspector')
  const stepText = useStepText()
  const isDesktop = useMediaQuery('(min-width: 1280px)')
  const [tab, setTab] = useState<InspectorTab>('settings')
  const command = step?.kind === 'action' ? stepProps.commandByUses.get(step.uses) : undefined
  const yamlMode = step?.kind === 'action' && stepProps.yamlStepKey === step.clientKey
  const { focus } = useContext(WorkflowProblemsContext)
  // A field that somebody picked is among the settings.
  useValueChange([focus], () => {
    if (focus) setTab('settings')
  })

  // The results belong to the step they were opened for. Another one, such as a new one, starts with its settings.
  useValueChange([step?.clientKey], () => {
    if (tab === 'output') setTab('settings')
  })

  if (isDesktop !== false) {
    if (startSelected) {
      return (
        <CanvasPanel
          ref={panelRef}
          label={t('startSettings')}
          title={t('start')}
          icon={<StartTile />}
          dismissLabel={t('close')}
          onDismiss={onDismiss}
          className='hidden xl:grid'
          bodyClassName='p-4'
        >
          {startContent}
        </CanvasPanel>
      )
    }
    if (!step) return null
    return (
      <CanvasPanel
        ref={panelRef}
        label={t('stepConfiguration')}
        title={stepText.title(step, command)}
        icon={<StepTile step={step} />}
        actions={
          <StepHeaderActions
            step={step}
            yamlMode={yamlMode}
            {...stepProps}
          />
        }
        dismissLabel={t('close')}
        onDismiss={onDismiss}
        className='hidden xl:grid'
      >
        <InspectorTabs
          step={step}
          command={command}
          tab={tab}
          onTabChange={setTab}
          {...stepProps}
        />
      </CanvasPanel>
    )
  }

  return (
    <ResponsiveDialog
      open={mobileOpen && (startSelected || Boolean(step))}
      onOpenChange={open => {
        if (!open) onClose()
      }}
    >
      <ResponsiveDialogContent
        className='overflow-hidden'
        drawerClassName='max-h-[88dvh]'
        dialogClassName='flex h-[min(48rem,calc(100dvh-2rem))] flex-col gap-0 p-0 sm:max-w-2xl sm:p-0'
        showCloseButton={startSelected}
        finalFocus={returnFocus}
      >
        {startSelected ? (
          <>
            <ResponsiveDialogTitle className='px-4 pt-4 text-base font-medium'>{t('start')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className='sr-only'>{t('startDescription')}</ResponsiveDialogDescription>
            <div className='scrollbar-thin min-h-0 overflow-y-auto px-4 pb-4'>{startContent}</div>
          </>
        ) : null}
        {!startSelected && step ? (
          <>
            <ResponsiveDialogTitle className='sr-only'>{t('editStep')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className='sr-only'>{t('editStepDescription')}</ResponsiveDialogDescription>
            <div className='grid min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden'>
              <AutomationStepInspectorHeader
                step={step}
                command={command}
                yamlMode={yamlMode}
                actionControl={
                  <StepHeaderActions
                    step={step}
                    yamlMode={yamlMode}
                    menuOnly
                    {...stepProps}
                  />
                }
                onToggleYaml={
                  step.kind === 'action'
                    ? () => stepProps.onYamlStepKeyChange(yamlMode ? null : step.clientKey)
                    : undefined
                }
                onClose={onClose}
              />
              <div className='scrollbar-thin min-h-0 overflow-y-auto'>
                <InspectorTabs
                  step={step}
                  command={command}
                  tab={tab}
                  onTabChange={setTab}
                  {...stepProps}
                />
              </div>
              <NextQuestion
                step={step}
                onClose={onClose}
              />
            </div>
          </>
        ) : null}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

/** On a phone, what is left to do comes one question after the other, each in the sheet of its step. */
function NextQuestion({ step, onClose }: { step: AutomationStepForm; onClose: () => void }) {
  const t = useTranslations('automationSteps.inspector.next')
  const { problems, pick, askWhen } = useContext(WorkflowProblemsContext)
  const open = problems.filter(problem => problem.stepKey !== null)
  const own = open.findLastIndex(({ stepKey }) => stepKey === step.clientKey)
  const next =
    open.slice(own + 1).find(({ stepKey }) => stepKey !== step.clientKey) ?? (own === -1 ? open[0] : undefined)
  if (!next && !askWhen) return null
  return (
    <div className='grid gap-2 border-t border-surface-border/60 p-4'>
      {next ? <p className='truncate text-sm text-foreground-muted'>{next.text}</p> : null}
      <div className='flex gap-2 *:flex-1'>
        <Button
          type='button'
          variant='secondary'
          onClick={onClose}
        >
          {t('close')}
        </Button>
        {next ? (
          <Button
            type='button'
            onClick={() => pick(next)}
          >
            {t('next')}
          </Button>
        ) : null}
        {!next && open.length === 0 ? (
          <Button
            type='button'
            onClick={() => {
              onClose()
              askWhen?.()
            }}
          >
            {t('when')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

const StartTile = () => (
  <span className='flex size-7 shrink-0 items-center justify-center rounded-control bg-foreground/8 text-foreground-muted'>
    <IconPlayerPlay
      aria-hidden
      className='size-4'
    />
  </span>
)

const StepTile = ({ step }: { step: AutomationStepForm }) => (
  <span
    className={cn(
      'flex size-7 shrink-0 items-center justify-center rounded-control',
      stepGroupToneClassName(stepGroupForStep(step))
    )}
  >
    <AutomationStepIcon
      step={step}
      className='size-4'
    />
  </span>
)

function StepHeaderActions({
  step,
  yamlMode,
  menuOnly = false,
  commands,
  commandByUses,
  stepActions,
  onYamlStepKeyChange,
  onChange
}: StepProps & { step: AutomationStepForm; yamlMode: boolean; menuOnly?: boolean }) {
  const t = useTranslations('automationSteps.inspector')
  return (
    <>
      {menuOnly || step.kind !== 'action' ? null : (
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={yamlMode ? t('editVisually') : t('editYaml')}
          title={yamlMode ? t('editVisually') : t('editYaml')}
          onClick={() => onYamlStepKeyChange(yamlMode ? null : step.clientKey)}
        >
          <IconFileCode
            aria-hidden
            className='size-4'
          />
        </Button>
      )}
      <StepActionsMenu
        key={step.clientKey}
        actions={stepActions}
        replace={
          step.kind === 'action' && !yamlMode
            ? {
                commands,
                value: step.uses,
                onReplace: uses => {
                  const input = getDefaultActionInput(uses, commandByUses.get(uses))
                  onChange({
                    ...step,
                    uses,
                    withJson: JSON.stringify(input, null, 2),
                    uiState: getActionUiStateFromInput(uses, input)
                  })
                }
              }
            : undefined
        }
      />
    </>
  )
}

function InspectorTabs({
  step,
  command,
  tab,
  onTabChange,
  ...stepProps
}: StepProps & {
  step: AutomationStepForm
  command?: WorkflowCommand
  tab: InspectorTab
  onTabChange: (tab: InspectorTab) => void
}) {
  const t = useTranslations('automationSteps.inspector')
  return (
    <TabsRoot
      value={tab}
      onValueChange={value => onTabChange(value as InspectorTab)}
      className='grid min-w-0 gap-4 px-4 pt-3 pb-5'
    >
      <TabsList
        ariaLabel={t('tabs.label')}
        className='w-fit max-w-full'
      >
        <TabsTrigger
          value='settings'
          icon={<IconAdjustmentsHorizontal className='size-4' />}
        >
          {t('tabs.settings')}
        </TabsTrigger>
        <TabsTrigger
          value='output'
          icon={<IconBraces className='size-4' />}
        >
          {t('tabs.output')}
        </TabsTrigger>
        <TabsTrigger
          value='last-run'
          icon={<IconHistory className='size-4' />}
        >
          {t('tabs.lastRun')}
        </TabsTrigger>
      </TabsList>
      <TabsPanel value='settings'>
        {tab === 'settings' ? (
          <StepSettings
            step={step}
            command={command}
            {...stepProps}
          />
        ) : null}
      </TabsPanel>
      <TabsPanel value='output'>
        {tab === 'output' ? (
          <AutomationStepOutputs
            step={step}
            command={command}
            rootSteps={stepProps.rootSteps}
            commandByUses={stepProps.commandByUses}
          />
        ) : null}
      </TabsPanel>
      <TabsPanel value='last-run'>{tab === 'last-run' ? <StepLastRunDetails stepId={step.id} /> : null}</TabsPanel>
    </TabsRoot>
  )
}

/** Runs the next steps on the machine that this step creates. Gone once a block does. */
function UseNewMachine({
  step,
  rootSteps,
  commands,
  onUse
}: {
  step: AutomationActionStepForm
  rootSteps: AutomationStepForm[]
  commands: WorkflowCommand[]
  onUse: () => void
}) {
  const t = useTranslations('automationSteps.inspector')
  const { onMachines } = useContext(StepSurroundingsContext)
  if (onMachines || !createdMachine(step, commands)) return null
  let used = false
  visitSteps(rootSteps, other => {
    if (other.kind !== 'machines' || Array.isArray(other.on)) return
    used ||= other.on.source === 'stepOutput' && other.on.stepId === step.id.trim()
  })
  if (used) return null
  return (
    <div className='grid gap-1.5'>
      <Button
        type='button'
        variant='secondary'
        className='w-fit'
        onClick={onUse}
      >
        <IconPlugConnected aria-hidden />
        {t('useMachine')}
      </Button>
      <p className='text-xs text-pretty text-foreground-muted'>{t('useMachineHint')}</p>
    </div>
  )
}

function StepSettings({
  step,
  command,
  rootSteps,
  commands,
  commandByUses,
  canTry,
  yamlStepKey,
  onChange,
  onUseMachine,
  onSelectStep
}: StepProps & { step: AutomationStepForm; command?: WorkflowCommand }) {
  const stepText = useStepText()
  const machineType = useContext(WorkflowMachineTypeContext)
  useFieldFocus(step.clientKey)
  const titleOf = useCallback(
    (item: AutomationStepForm) =>
      stepText.title(item, item.kind === 'action' ? commandByUses.get(item.uses) : undefined),
    [commandByUses, stepText]
  )
  const stepOptions = useMemo(
    () => collectStepReferenceOptions(rootSteps, step.clientKey, commandByUses, stepText.title),
    [commandByUses, rootSteps, step.clientKey, stepText]
  )
  const needsValues = step.kind === 'machines' || (step.kind === 'repeat' && step.mode === 'forEach')
  const values = useMemo(
    () => (needsValues ? placeOf(rootSteps, commandByUses, step.clientKey)?.values : undefined),
    [commandByUses, needsValues, rootSteps, step.clientKey]
  )
  const jumpTargets = useMemo(
    () =>
      step.kind === 'ref'
        ? (formJumpTargets(rootSteps).get(step.clientKey) ?? []).map(target => ({
            id: target.id,
            title: titleOf(target.step)
          }))
        : undefined,
    [rootSteps, step, titleOf]
  )
  if (step.kind === 'action' && yamlStepKey === step.clientKey)
    return (
      <AutomationStepYamlEditor
        step={step}
        command={command}
        onChange={onChange}
      />
    )

  return (
    <div className='grid min-w-0 gap-6'>
      <StepProblems stepKey={step.clientKey} />
      {canLoseData(command, machineType) ? <DataLossMark /> : null}
      {step.kind === 'action' ? (
        <WrittenStepNote {...{ step, rootSteps, commandByUses, titleOf, onSelectStep }} />
      ) : null}
      <StepNameField
        step={step}
        type={stepText.type(step, command)}
        onChange={onChange}
      />
      {step.kind === 'action' ? (
        <>
          <div data-step-fields=''>
            <AutomationStepEditor {...{ step, commands, stepOptions, onChange }} />
          </div>
          {command?.management?.creates?.undo ? <AfterRunSetting stepId={step.id.trim()} /> : null}
          <UseNewMachine
            step={step}
            rootSteps={rootSteps}
            commands={commands}
            onUse={onUseMachine}
          />
          {canTry && command ? (
            <TryStep
              key={step.clientKey}
              step={step}
              command={command}
              title={titleOf(step)}
            />
          ) : null}
          <AutomationStepOutcomesEditor
            key={`${step.clientKey}-outcomes`}
            step={step}
            onChange={onChange}
          />
        </>
      ) : (
        <AutomationStepBlockSettingsEditor
          key={step.clientKey}
          step={step}
          stepOptions={stepOptions}
          jumpTargets={jumpTargets}
          values={values}
          titleOf={titleOf}
          onChange={onChange}
        />
      )}
    </div>
  )
}
