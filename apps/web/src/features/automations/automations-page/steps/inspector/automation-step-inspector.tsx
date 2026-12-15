'use client'

import { useMemo, useState, type ReactNode, type Ref } from 'react'
import { IconAdjustmentsHorizontal, IconBraces, IconFileCode, IconHistory, IconPlayerPlay } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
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
import { useStepText, type StepsTranslator } from '../shared/automation-step-utils'
import { formJumpTargets } from '../tree/automation-step-tree'
import { AutomationStepInspectorHeader } from './automation-step-inspector-header'
import { AutomationStepOutputs } from './automation-step-outputs'
import { StepActionsMenu, type StepMenuActions } from './step-actions-menu'
import { useMediaQuery } from './use-media-query'
import type { AutomationStepForm } from '../../editor/builder-utils'
import type {
  StepReferenceIssueField,
  StepReferenceIssueReason,
  StepReferenceIssues
} from '../shared/automation-step-reference-issues'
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
  const t = useTranslations('automationSteps.inspector')
  const stepText = useStepText()
  const isDesktop = useMediaQuery('(min-width: 1280px)')
  const [tab, setTab] = useState<InspectorTab>('settings')
  const command = step?.kind === 'action' ? stepProps.commandByUses.get(step.uses) : undefined
  const yamlMode = step?.kind === 'action' && stepProps.yamlStepKey === step.clientKey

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
  command?: AutomationCommand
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
        variant='resource'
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
          />
        ) : null}
      </TabsPanel>
      <TabsPanel value='last-run'>{tab === 'last-run' ? <StepLastRunDetails stepId={step.id} /> : null}</TabsPanel>
    </TabsRoot>
  )
}

const emptyBranchMessage = (t: StepsTranslator, kind: string) => {
  if (kind === 'condition') return t('inspector.emptyBranch.condition')
  if (kind === 'repeat') return t('inspector.emptyBranch.repeat')
  return t('inspector.emptyBranch.switch')
}

const issueFieldText = (t: StepsTranslator, field: StepReferenceIssueField) => {
  if (field.kind === 'source') return t('inspector.issues.field.source', { key: field.key })
  if (field.kind === 'switchValue') return t('inspector.issues.field.switchValue')
  if (field.kind === 'ruleValue') return t('inspector.issues.field.ruleValue', { group: field.group, rule: field.rule })
  return t('inspector.issues.field.ruleComparison', { group: field.group, rule: field.rule })
}

const issueReasonText = (t: StepsTranslator, reason: StepReferenceIssueReason) => {
  if (reason.kind === 'wrongInputType') return t('inspector.issues.reason.wrongInputType', { type: reason.type })
  return t(`inspector.issues.reason.${reason.kind}`)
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
  const stepText = useStepText()
  const { t } = stepText
  const stepOptions = useMemo(
    () => collectStepReferenceOptions(rootSteps, step.clientKey, commandByUses, stepText.title),
    [commandByUses, rootSteps, step.clientKey, stepText]
  )
  const jumpTargets = useMemo(
    () =>
      step.kind === 'ref'
        ? (formJumpTargets(rootSteps).get(step.clientKey) ?? []).map(target => ({
            id: target.id,
            title: stepText.title(
              target.step,
              target.step.kind === 'action' ? commandByUses.get(target.step.uses) : undefined
            )
          }))
        : undefined,
    [commandByUses, rootSteps, step, stepText]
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
          title={t('inspector.emptyBranch.title')}
        >
          {emptyBranchMessage(t, step.kind)}
        </Notice>
      ) : null}
      {referenceIssues ? (
        <Notice
          tone='warning'
          className='mb-4'
          title={t('inspector.issues.title')}
        >
          <ul className='grid list-disc gap-1 pl-4 [overflow-wrap:anywhere]'>
            {referenceIssues.issues.map(({ field, reference, reason }, index) => (
              <li key={`${reference}:${index}`}>
                {t.rich('inspector.issues.item', {
                  field: issueFieldText(t, field),
                  reference,
                  reason: issueReasonText(t, reason),
                  code: chunks => <code>{chunks}</code>
                })}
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
