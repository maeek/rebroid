'use client'

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { Section } from '@/components/ui/section'
import { toast } from '@/hooks/use-toast'
import {
  defaultConditionStep,
  defaultRepeatStep,
  defaultStep,
  defaultSwitchStep,
  type AutomationStepForm
} from '../../editor/builder-utils'
import { workflowBlockChoices } from '../catalog/automation-action-picker'
import { getStepListDropId } from '../list/automation-step-drop-target'
import { useAutomationStepsContext } from '../list/automation-steps-context'
import { useHasWorkflowLastRun, WorkflowLastRunSummary } from '../run-status/workflow-last-run'
import {
  cloneAutomationStep,
  copyAutomationStepToClipboard,
  readAutomationStepFromClipboard
} from '../shared/automation-step-clipboard'
import { stepTitle } from '../shared/automation-step-utils'
import { visitStepScopes } from '../tree/automation-step-tree'
import { AutomationStepAddRow } from './automation-step-add-row'
import { AutomationStepBranchLane } from './automation-step-branch-lane'
import { AutomationStepDropIndicator } from './automation-step-drop-indicator'
import { AutomationStepOutlineRow } from './automation-step-outline-row'

export function AutomationStepOutlineListView({
  listId,
  steps,
  root = false
}: {
  listId: string
  steps: AutomationStepForm[]
  root?: boolean
}) {
  const {
    rootSteps,
    commands,
    commandByUses,
    openBlockKeys,
    dropTarget,
    onSelectStep,
    onOpenBlock,
    onListChange,
    onDeleteStep
  } = useAutomationStepsContext()
  const { setNodeRef } = useDroppable({
    id: getStepListDropId(listId),
    data: { type: 'step-list', listId }
  })
  const hasLastRun = useHasWorkflowLastRun()
  const dropTargetIndex = dropTarget?.listId === listId ? dropTarget.index : null
  const listItemsRef = useRef<HTMLDivElement | null>(null)
  const setListRef = useCallback(
    (node: HTMLDivElement | null) => {
      listItemsRef.current = node
      setNodeRef(node)
    },
    [setNodeRef]
  )
  const [dropIndicatorTop, setDropIndicatorTop] = useState<number | null>(null)

  useLayoutEffect(() => {
    const listElement = listItemsRef.current
    if (dropTargetIndex === null || !listElement) {
      setDropIndicatorTop(null)
      return
    }

    const rows = Array.from(listElement.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement && child.dataset.automationStepItem === 'true'
    )
    const targetRow = rows[dropTargetIndex]
    const previousRow = rows[dropTargetIndex - 1]
    // Rows start with a 1.5rem insert gap and the add row sits 0.75rem below the last step: aim for their middles.
    let referenceTop = listElement.offsetHeight / 2
    if (targetRow) referenceTop = targetRow.offsetTop + 12
    else if (previousRow) referenceTop = previousRow.offsetTop + previousRow.offsetHeight + 6
    setDropIndicatorTop(referenceTop)
  }, [dropTargetIndex, steps])

  const insertSteps = (index: number, nextStep: AutomationStepForm) => {
    onListChange(listId, [...steps.slice(0, index), nextStep, ...steps.slice(index)])
    onSelectStep(nextStep.clientKey)
    if (nextStep.kind !== 'action') onOpenBlock(nextStep.clientKey)
  }

  const addStep = (choice: string, at = steps.length) => {
    const kind = workflowBlockChoices.find(block => block === choice) ?? 'action'
    const index = steps.length + 1
    let step: AutomationStepForm
    switch (kind) {
      case 'condition':
        step = { ...defaultConditionStep(index), thenSteps: [] }
        break
      case 'switch':
        step = { ...defaultSwitchStep(index), cases: [] }
        break
      case 'repeat':
        step = { ...defaultRepeatStep(index), steps: [] }
        break
      case 'action': {
        const action = commands.find(command => command.uses === choice)
        if (!action) return
        step = defaultStep(action, index)
        break
      }
    }
    const usedIds = new Set<string>()
    visitStepScopes(rootSteps, (_, id) => {
      usedIds.add(id)
    })
    const base = step.id
    let suffix = 2
    while (usedIds.has(step.id)) step.id = `${base}-${suffix++}`
    insertSteps(at, step)
  }

  const duplicateStep = (index: number) => {
    const source = steps[index]
    if (!source) return
    insertSteps(index + 1, cloneAutomationStep(source, rootSteps))
  }

  const pasteStep = async (at = steps.length) => {
    try {
      const nextStep = await readAutomationStepFromClipboard(rootSteps)
      if (!nextStep) {
        toast({
          title: 'Clipboard does not contain a workflow block',
          variant: 'danger'
        })
        return
      }
      insertSteps(at, nextStep)
      toast({ title: 'Block pasted' })
    } catch (error) {
      toast({
        title: 'Could not paste block',
        description: error instanceof Error ? error.message : 'Clipboard access failed.',
        variant: 'danger'
      })
    }
  }

  return (
    <Section
      surface='plain'
      title={root ? 'Step sequence' : undefined}
      description={root && hasLastRun ? <WorkflowLastRunSummary /> : undefined}
      className='min-w-0'
      contentClassName='gap-3'
    >
      <div className='grid min-w-0 gap-2'>
        <div
          ref={setListRef}
          className='relative grid min-h-10 [--step-spine-x:4.25rem]'
        >
          {steps.map((step, index) => (
            <div
              key={step.clientKey}
              data-automation-step-item='true'
              className='grid min-w-0'
            >
              <AutomationStepAddRow
                variant='gap'
                commands={commands}
                insertLabel={`before ${stepTitle(step, step.kind === 'action' ? commandByUses.get(step.uses) : undefined)}`}
                onAdd={choice => addStep(choice, index)}
                onPaste={() => void pasteStep(index)}
              />
              <AutomationStepOutlineRow
                listId={listId}
                step={step}
                index={index}
                canMoveUp={index > 0}
                canMoveDown={index < steps.length - 1}
                onCopy={() => {
                  void copyAutomationStepToClipboard(step)
                    .then(() => toast({ title: 'Block copied' }))
                    .catch(error =>
                      toast({
                        title: 'Could not copy block',
                        description: error instanceof Error ? error.message : 'Clipboard access failed.',
                        variant: 'danger'
                      })
                    )
                }}
                onDuplicate={() => duplicateStep(index)}
                onDelete={() => onDeleteStep(step.clientKey)}
              />
              {step.kind !== 'action' && openBlockKeys.includes(step.clientKey) ? (
                <div className='mt-2'>
                  <AutomationStepBranchLanes step={step} />
                </div>
              ) : null}
            </div>
          ))}
          <div className={steps.length ? 'mt-3' : undefined}>
            <AutomationStepAddRow
              dropping={steps.length === 0 && dropTargetIndex !== null}
              commands={commands}
              onAdd={addStep}
              onPaste={() => void pasteStep()}
            />
          </div>
          {dropIndicatorTop !== null ? <AutomationStepDropIndicator top={dropIndicatorTop} /> : null}
        </div>
      </div>
    </Section>
  )
}

function AutomationStepBranchLanes({ step }: { step: Exclude<AutomationStepForm, { kind: 'action' }> }) {
  if (step.kind === 'condition') {
    return (
      <div className='grid gap-3'>
        <AutomationStepBranchLane title='Then'>
          <AutomationStepOutlineListView
            listId={`${step.clientKey}:then`}
            steps={step.thenSteps}
          />
        </AutomationStepBranchLane>
        <AutomationStepBranchLane title='Otherwise'>
          <AutomationStepOutlineListView
            listId={`${step.clientKey}:else`}
            steps={step.elseSteps}
          />
        </AutomationStepBranchLane>
      </div>
    )
  }

  if (step.kind === 'switch') {
    return (
      <div className='grid gap-3'>
        {step.cases.map(item => (
          <AutomationStepBranchLane
            key={item.clientKey}
            title={`Case ${JSON.stringify(item.value) ?? 'unset'}`}
          >
            <AutomationStepOutlineListView
              listId={`${step.clientKey}:case:${item.clientKey}`}
              steps={item.steps}
            />
          </AutomationStepBranchLane>
        ))}
        <AutomationStepBranchLane title='Otherwise'>
          <AutomationStepOutlineListView
            listId={`${step.clientKey}:default`}
            steps={step.defaultSteps}
          />
        </AutomationStepBranchLane>
      </div>
    )
  }

  return (
    <AutomationStepBranchLane title='Repeated steps'>
      <AutomationStepOutlineListView
        listId={`${step.clientKey}:steps`}
        steps={step.steps}
      />
    </AutomationStepBranchLane>
  )
}
