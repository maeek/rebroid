'use client'

import { useMemo, useState, type ReactNode, type Ref } from 'react'
import { IconAdjustmentsHorizontal, IconBraces, IconFileCode, IconHistory, IconPlayerPlay } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { TabsList, TabsPanel, TabsRoot, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { getActionUiStateFromInput, getDefaultActionInput } from '../../actions/action-registry'
import { CanvasPanel } from '../canvas/canvas-panel'
import { AutomationStepIcon } from '../catalog/automation-command-catalog'
import { stepGroupForStep, stepGroupToneClassName } from '../catalog/automation-step-palette'
import { AutomationStepBlockSettingsEditor } from '../editors/automation-step-block-settings-editor'
import { AutomationStepEditor } from '../editors/automation-step-editor'
import { AutomationStepOutcomesEditor } from '../editors/automation-step-outcomes-editor'
import { AutomationStepYamlEditor } from '../editors/automation-step-yaml-editor'
import { StepLastRunDetails } from '../run-status/workflow-last-run'
import { collectStepReferenceOptions } from '../shared/automation-step-reference-options'
import { stepTitle } from '../shared/automation-step-utils'
import { formJumpTargets } from '../tree/automation-step-tree'
import { AutomationStepInspectorHeader } from './automation-step-inspector-header'
import { AutomationStepOutputs } from './automation-step-outputs'
import { StepActionsMenu, type StepMenuActions } from './step-actions-menu'
import { useMediaQuery } from './use-media-query'
import type { AutomationStepForm } from '../../editor/builder-utils'
import type { StepReferenceIssues } from '../shared/automation-step-reference-issues'
import type { AutomationCommand } from '@/shared/contracts/automation'

type InspectorTab = 'settings' | 'output' | 'last-run'

type StepProps = {
  rootSteps: AutomationStepForm[]
  commands: AutomationCommand[]
  commandByUses: Map<string, AutomationCommand>
  referenceIssues?: StepReferenceIssues
  yamlStepKey: string | null
  onYamlStepKeyChange: (clientKey: string | null) => void
  onChange: (step: AutomationStepForm) => void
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
  const isDesktop = useMediaQuery('(min-width: 1280px)')
  const [tab, setTab] = useState<InspectorTab>('settings')
  const command = step?.kind === 'action' ? stepProps.commandByUses.get(step.uses) : undefined
  const yamlMode = step?.kind === 'action' && stepProps.yamlStepKey === step.clientKey

  if (isDesktop !== false) {
    if (startSelected) {
      return (
        <CanvasPanel
          ref={panelRef}
          label='Start settings'
          title='Start'
          icon={<StartTile />}
          dismissLabel='Close inspector'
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
        label='Step configuration'
        title={stepTitle(step, command)}
        icon={<StepTile step={step} />}
        actions={
          <StepHeaderActions
            step={step}
            yamlMode={yamlMode}
            {...stepProps}
          />
        }
        dismissLabel='Close inspector'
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
            <ResponsiveDialogTitle className='px-4 pt-4 text-base font-medium'>Start</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className='sr-only'>
              How this workflow starts and the values it takes.
            </ResponsiveDialogDescription>
            <div className='scrollbar-thin min-h-0 overflow-y-auto px-4 pb-4'>{startContent}</div>
          </>
        ) : null}
        {!startSelected && step ? (
          <>
            <ResponsiveDialogTitle className='sr-only'>Edit step</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className='sr-only'>
              Edit the selected workflow step.
            </ResponsiveDialogDescription>
            <div className='grid min-h-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden'>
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
            </div>
          </>
        ) : null}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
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
  return (
    <>
      {menuOnly || step.kind !== 'action' ? null : (
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={yamlMode ? 'Edit visually' : 'Edit YAML'}
          title={yamlMode ? 'Edit visually' : 'Edit YAML'}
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
  command?: AutomationCommand
  tab: InspectorTab
  onTabChange: (tab: InspectorTab) => void
}) {
  return (
    <TabsRoot
      value={tab}
      onValueChange={value => onTabChange(value as InspectorTab)}
      className='grid min-w-0 gap-4 px-4 pt-3 pb-5'
    >
      <TabsList
        ariaLabel='Step details'
        variant='resource'
        className='w-fit max-w-full'
      >
        <TabsTrigger
          value='settings'
          icon={<IconAdjustmentsHorizontal className='size-4' />}
        >
          Settings
        </TabsTrigger>
        <TabsTrigger
          value='output'
          icon={<IconBraces className='size-4' />}
        >
          Output
        </TabsTrigger>
        <TabsTrigger
          value='last-run'
          icon={<IconHistory className='size-4' />}
        >
          Last run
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
          />
        ) : null}
      </TabsPanel>
      <TabsPanel value='last-run'>{tab === 'last-run' ? <StepLastRunDetails stepId={step.id} /> : null}</TabsPanel>
    </TabsRoot>
  )
}

const emptyBranchMessage = (kind: string) => {
  if (kind === 'condition') return 'The Then branch needs at least one step.'
  if (kind === 'repeat') return 'The repeat body needs at least one step.'
  return 'Each case needs at least one step.'
}

function StepSettings({
  step,
  command,
  rootSteps,
  commands,
  commandByUses,
  referenceIssues,
  yamlStepKey,
  onChange
}: StepProps & { step: AutomationStepForm; command?: AutomationCommand }) {
  const stepOptions = useMemo(
    () => collectStepReferenceOptions(rootSteps, step.clientKey, commandByUses),
    [commandByUses, rootSteps, step.clientKey]
  )
  const jumpTargets = useMemo(
    () =>
      step.kind === 'ref'
        ? (formJumpTargets(rootSteps).get(step.clientKey) ?? []).map(target => ({
            id: target.id,
            title: stepTitle(
              target.step,
              target.step.kind === 'action' ? commandByUses.get(target.step.uses) : undefined
            )
          }))
        : undefined,
    [commandByUses, rootSteps, step]
  )
  const yamlMode = step.kind === 'action' && yamlStepKey === step.clientKey
  const emptyRequiredBranch =
    (step.kind === 'condition' && step.thenSteps.length === 0) ||
    (step.kind === 'repeat' && step.steps.length === 0) ||
    (step.kind === 'switch' && step.cases.some(item => item.steps.length === 0))

  return (
    <div className='min-w-0'>
      {emptyRequiredBranch ? (
        <Notice
          tone='warning'
          className='mb-4'
          title='Add a step to this block'
        >
          {emptyBranchMessage(step.kind)}
        </Notice>
      ) : null}
      {referenceIssues ? (
        <Notice
          tone='warning'
          className='mb-4'
          title='Broken step references'
        >
          <ul className='grid list-disc gap-1 pl-4 [overflow-wrap:anywhere]'>
            {referenceIssues.issues.map(({ field, reference, reason }) => (
              <li key={field}>
                {field} uses <code>{reference}</code>, {reason}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {step.kind === 'action' && yamlMode ? (
        <AutomationStepYamlEditor
          step={step}
          command={command}
          onChange={onChange}
        />
      ) : null}
      {step.kind === 'action' && !yamlMode ? (
        <div className='grid gap-6'>
          <AutomationStepEditor
            step={step}
            commands={commands}
            stepOptions={stepOptions}
            onChange={onChange}
          />
          <AutomationStepOutcomesEditor
            key={step.clientKey}
            step={step}
            onChange={onChange}
          />
        </div>
      ) : null}
      {step.kind === 'action' ? null : (
        <AutomationStepBlockSettingsEditor
          step={step}
          stepOptions={stepOptions}
          jumpTargets={jumpTargets}
          onChange={onChange}
        />
      )}
    </div>
  )
}
