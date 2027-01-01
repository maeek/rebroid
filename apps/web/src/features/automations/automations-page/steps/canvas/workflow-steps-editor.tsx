'use client'

import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { IconAlertTriangle, IconFocusCentered, IconListCheck, IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useReorderFeedback } from '@/hooks/use-reorder-feedback'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { cn } from '@/lib/utils'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import { TellMeSetting } from '../../editor/tell-me-setting'
import { WorkflowInputSettings } from '../../editor/workflow-input-settings'
import { AutomationStepInspector } from '../inspector/automation-step-inspector'
import { useMediaQuery } from '../inspector/use-media-query'
import { WorkflowLastRunSummary } from '../run-status/workflow-last-run'
import {
  cloneAutomationStep,
  isAutomationStepForm,
  readAutomationStepFromText
} from '../shared/automation-step-clipboard'
import { createStepForChoice } from '../shared/automation-step-create'
import { rewriteAutomationStepReferences } from '../shared/automation-step-reference-rewrite'
import {
  collectStepKeys,
  firstStepKey,
  selectionAfterDelete,
  WORKFLOW_START_KEY
} from '../shared/automation-step-selection'
import { StepNamesContext, useStepText } from '../shared/automation-step-utils'
import { StepPlaceProvider } from '../shared/step-place-provider'
import { WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { isWarning, WorkflowProblemsContext } from '../shared/workflow-problems-context'
import {
  findStepById,
  findStepLocation,
  movableLength,
  moveStepByOffset,
  otherStepIds,
  replaceStepInList,
  ROOT_STEP_LIST_ID,
  stepListById,
  updateStepList,
  visitSteps
} from '../tree/automation-step-tree'
import { listPlaces } from '../tree/list-places'
import { nestedListsForStep } from '../tree/step-branches'
import { useWorkflowLibraryOpen } from './use-workflow-library-open'
import { WorkflowCanvas, type CanvasInsets, type WorkflowCanvasHandle } from './workflow-canvas'
import { WorkflowStepLibrary } from './workflow-step-library'
import type { StepInsert, WorkflowStartChip } from './workflow-canvas-model'
import type { AutomationStepForm } from '../../editor/step-form'
import type { StepMenuActions } from '../inspector/step-actions-menu'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'

/** Whether a paste lands in a text field, which keeps it instead of the workflow taking it as a step. */
const isEditablePasteTarget = (target: EventTarget | null) => {
  if (!(target instanceof Element)) return false
  if (target instanceof HTMLElement && target.isContentEditable) return true
  const editable = target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
  if (!editable) return false
  if (editable instanceof HTMLInputElement) return editable.type !== 'checkbox' && editable.type !== 'radio'
  return true
}

/** Puts a step into a list. What always runs at the end stays one block, so a second one joins it. */
const withStep = (list: AutomationStepForm[], index: number, step: AutomationStepForm) => {
  const end = list.at(-1)
  return step.kind === 'always' && end?.kind === 'always'
    ? [...list.slice(0, -1), { ...end, steps: [...end.steps, ...step.steps] }]
    : [...list.slice(0, index), step, ...list.slice(index)]
}

const holdsMachines = (step: AutomationStepForm) => {
  let holds = false
  visitSteps([step], ({ kind }) => {
    holds ||= kind === 'machines'
  })
  return holds
}

/**
 * The visual workflow editor: the canvas, the step library beside it and the inspector over it. Steps stay a tree of
 * forms; every edit goes back through `onChange`, so undo, redo and the YAML see the same changes.
 */
export function WorkflowStepsEditor({
  steps,
  commands,
  canTry = false,
  selectedStepKey,
  yamlStepKey,
  onSelectStep,
  onYamlStepKeyChange,
  onChange,
  onStepChange,
  header,
  startChips = [],
  onShowProblems,
  emptyOffer,
  className
}: {
  steps: AutomationStepForm[]
  commands: WorkflowCommand[]
  /** Whether the account may run a single step to see what it does. */
  canTry?: boolean
  selectedStepKey: string | null
  yamlStepKey: string | null
  onSelectStep: (clientKey: string | null) => void
  onYamlStepKeyChange: (clientKey: string | null) => void
  onChange: (steps: AutomationStepForm[]) => void
  onStepChange: (index: number, step: AutomationStepForm) => void
  /** How the workflow starts: shown above its inputs when the Start node is selected. */
  header?: ReactNode
  startChips?: WorkflowStartChip[]
  /** Opens the list of what is left to do, where the toolbar has no room for it. */
  onShowProblems?: () => void
  /** What a workflow without steps can begin with. */
  emptyOffer?: ReactNode
  className?: string
}) {
  const workspaceRef = useRef<HTMLDivElement | null>(null)
  const libraryRef = useRef<HTMLElement | null>(null)
  const inspectorRef = useRef<HTMLElement | null>(null)
  // Unknown until mounted: the library waits for it, so a phone never flashes the desktop panel on load.
  const desktopQuery = useMediaQuery('(min-width: 1280px)')
  const isDesktop = desktopQuery === true
  const [libraryDrawerOpen, setLibraryDrawerOpen] = useState(false)
  const canvasRef = useRef<WorkflowCanvasHandle | null>(null)
  const inspectorId = useId()
  const { reportMove, announcement } = useReorderFeedback(workspaceRef)
  const stepText = useStepText()
  const { t } = stepText
  const tProblems = useTranslations('workflowEditorBlocks.problems')
  const findStepButton = useCallback(
    (key: string | null) =>
      Array.from(workspaceRef.current?.querySelectorAll<HTMLButtonElement>('button[data-step-select]') ?? []).find(
        button => button.dataset.stepSelect === key
      ) ?? null,
    []
  )
  const returnFocus = () => findStepButton(selectedStepKey)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const { problems, tried, focus } = useContext(WorkflowProblemsContext)
  // A picked problem has already selected its step. A phone shows the step in a sheet.
  useValueChange([focus], () => {
    if (focus) setInspectorOpen(true)
  })
  const selectStep = useCallback(
    (key: string | null) => {
      onSelectStep(key)
      setInspectorOpen(Boolean(key))
    },
    [onSelectStep]
  )
  const safeSteps = useMemo(() => steps.filter(isAutomationStepForm), [steps])
  const hasInvalidSteps = safeSteps.length !== steps.length
  const commandByUses = useMemo(() => new Map(commands.map(command => [command.uses, command])), [commands])
  const selectedStep = selectedStepKey ? findStepById(safeSteps, selectedStepKey) : null
  const places = useMemo(() => listPlaces(safeSteps), [safeSteps])
  // Cards read the names of other steps, so the map changes only when a name does.
  const nameList = useMemo(() => {
    const names: [string, string][] = []
    visitSteps(safeSteps, (step, id) => {
      names.push([id, stepText.title(step, step.kind === 'action' ? commandByUses.get(step.uses) : undefined)])
    })
    return JSON.stringify(names)
  }, [commandByUses, safeSteps, stepText])
  const stepNames = useMemo(() => new Map(JSON.parse(nameList) as [string, string][]), [nameList])
  const startSelected = selectedStepKey === WORKFLOW_START_KEY
  const libraryOpen = useWorkflowLibraryOpen()
  const selectedLocation = selectedStepKey ? findStepLocation(safeSteps, selectedStepKey) : null

  const reportStepMove = useCallback(
    (next: AutomationStepForm[], stepId: string) => {
      if (next === safeSteps) return
      const after = findStepLocation(next, stepId)
      const moved = findStepById(next, stepId)
      if (!after || !moved) return
      onChange(next)
      reportMove(
        stepId,
        stepText.title(moved, moved.kind === 'action' ? commandByUses.get(moved.uses) : undefined),
        after.index + 1
      )
    },
    [safeSteps, onChange, reportMove, commandByUses, stepText]
  )

  const deleteStep = useCallback(
    (stepId: string, keyboard = false) => {
      const location = findStepLocation(safeSteps, stepId)
      const deleted = findStepById(safeSteps, stepId)
      if (!location || !deleted) return

      const deletedKeys = new Set(collectStepKeys([deleted]))
      let fallback: string | null = null
      const next = updateStepList(safeSteps, location.listId, list => {
        fallback = selectionAfterDelete(list, location.index)
        return list.filter(step => step.clientKey !== stepId)
      })
      const selection = fallback ?? firstStepKey(next)
      onChange(next)
      if (selectedStepKey && !deletedKeys.has(selectedStepKey)) return
      if (keyboard) {
        onSelectStep(selection)
        if (!selection) setInspectorOpen(false)
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) {
            const target = findStepButton(selection) ?? workspaceRef.current
            target?.focus()
          }
        })
      } else {
        selectStep(selection)
      }
    },
    [findStepButton, onChange, onSelectStep, safeSteps, selectStep, selectedStepKey]
  )

  useEffect(() => {
    if (!selectedStepKey) return
    const handleDelete = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return
      if (event.key !== 'Delete' && event.key !== 'Backspace') return

      const workspace = workspaceRef.current
      const target = event.target
      if (!workspace || workspace.closest('[inert]') || !(target instanceof HTMLElement)) return
      if (target.closest('[data-workflow-inputs]')) return
      if (target !== document.body && !workspace.contains(target) && !target.closest('[data-workflow-toolbar]')) return
      if (
        target.isContentEditable ||
        target.closest(
          'input, textarea, select, [contenteditable], [role="textbox"], [role="combobox"], [role="menu"], [role="dialog"], .monaco-editor'
        )
      )
        return
      if (document.querySelector('[role="dialog"][data-open], [role="alertdialog"][data-open]')) return

      event.preventDefault()
      deleteStep(selectedStepKey, true)
    }

    window.addEventListener('keydown', handleDelete)
    return () => window.removeEventListener('keydown', handleDelete)
  }, [deleteStep, selectedStepKey])

  const updateStep = useCallback(
    (listId: string, index: number, nextStep: AutomationStepForm) => {
      const previousId = findStepById(safeSteps, nextStep.clientKey)?.id.trim()
      const nextId = nextStep.id.trim()
      // References to an ID another step shares are ambiguous, so they are left alone.
      if (
        previousId &&
        nextId &&
        previousId !== nextId &&
        !otherStepIds(safeSteps, nextStep.clientKey).has(previousId)
      ) {
        onChange(
          rewriteAutomationStepReferences(
            replaceStepInList(safeSteps, listId, index, nextStep),
            new Map([[previousId, nextId]])
          )
        )
        return
      }
      if (listId === ROOT_STEP_LIST_ID) onStepChange(index, nextStep)
      else onChange(replaceStepInList(safeSteps, listId, index, nextStep))
    },
    [onChange, onStepChange, safeSteps]
  )

  const moveStep = useCallback(
    (listId: string, stepId: string, offset: -1 | 1) =>
      reportStepMove(moveStepByOffset(safeSteps, listId, stepId, offset), stepId),
    [reportStepMove, safeSteps]
  )

  const insertStep = useCallback(
    (insert: StepInsert, nextStep: AutomationStepForm) => {
      const place = places.get(insert.listId)
      if (place?.onMachines && holdsMachines(nextStep)) {
        toast({ title: t('editor.noNestedMachines'), variant: 'danger' })
        return
      }
      const listId = nextStep.kind === 'always' ? (place?.endListId ?? ROOT_STEP_LIST_ID) : insert.listId
      const end = nextStep.kind === 'always' ? stepListById(safeSteps, listId)?.at(-1) : undefined
      onChange(updateStepList(safeSteps, listId, list => withStep(list, insert.index, nextStep)))
      selectStep(end?.kind === 'always' ? end.clientKey : nextStep.clientKey)
    },
    [onChange, places, safeSteps, selectStep, t]
  )

  const workflowType = useContext(WorkflowMachineTypeContext)
  const insertChoice = useCallback(
    (insert: StepInsert, choice: string) => {
      const list = stepListById(safeSteps, insert.listId) ?? []
      const nextStep = createStepForChoice(choice, {
        commands,
        rootSteps: safeSteps,
        index: list.length + 1,
        previous: list[insert.index - 1],
        machineType: workflowType
      })
      if (nextStep) insertStep(insert, nextStep)
    },
    [commands, insertStep, safeSteps, workflowType]
  )

  /** Where the library adds: after the selected step, in a selected block that is empty, or at the end. */
  const libraryInsert = useMemo<StepInsert>(() => {
    if (startSelected) return { listId: ROOT_STEP_LIST_ID, index: 0 }
    // The first list of a block, which is the one that it cannot do without.
    const inside = selectedStep && selectedStep.kind !== 'action' ? nestedListsForStep(selectedStep)[0] : undefined
    if (inside && (selectedStep?.kind === 'always' || inside.steps.length === 0))
      return { listId: inside.id, index: inside.steps.length }
    if (selectedLocation) return { listId: selectedLocation.listId, index: selectedLocation.index + 1 }
    return { listId: ROOT_STEP_LIST_ID, index: movableLength(safeSteps) }
  }, [safeSteps, selectedLocation, selectedStep, startSelected])

  const pasteStepAtRoot = useCallback(
    (nextStep: AutomationStepForm) => {
      insertStep({ listId: ROOT_STEP_LIST_ID, index: movableLength(safeSteps) }, nextStep)
      toast({ title: t('clipboard.pasted') })
    },
    [insertStep, safeSteps, t]
  )

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (workspaceRef.current?.closest('[inert]')) return
      if (isEditablePasteTarget(event.target)) return
      if (event.target instanceof Element && event.target.closest('[data-workflow-inputs]')) return

      const text = event.clipboardData?.getData('text/plain') ?? ''
      if (!text.trim()) return

      const step = readAutomationStepFromText(text, safeSteps)
      if (!step) return

      event.preventDefault()
      pasteStepAtRoot(step)
    }

    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  }, [pasteStepAtRoot, safeSteps])

  /** On xl the canvas runs under the floating panels: fit the drawing into the space they leave. */
  const canvasInsets = useCallback((): CanvasInsets | null => {
    const gap = 24
    // On phones the editor bar floats over the bottom of the canvas.
    const mobileBar = document.querySelector("[data-mobile-chrome-takeover='page']")?.getBoundingClientRect()
    if (mobileBar) {
      return {
        top: gap,
        right: gap,
        bottom: window.innerHeight - mobileBar.top + gap,
        left: gap,
        controlsLeft: 8
      }
    }
    if (!window.matchMedia('(min-width: 1280px)').matches) return null
    const main = document.getElementById('main-content')
    const sidebarRight = main ? Number.parseFloat(getComputedStyle(main).paddingLeft) || 0 : 0
    const panel = libraryRef.current?.getBoundingClientRect()
    const inspector = inspectorRef.current?.getBoundingClientRect()
    const toolbar = document.querySelector('[data-workflow-toolbar]')?.getBoundingClientRect()
    return {
      top: (toolbar?.bottom ?? 0) + gap,
      left: Math.max(sidebarRight, panel?.width ? panel.right : 0) + gap,
      right: inspector?.width ? window.innerWidth - inspector.left + gap : gap,
      bottom: gap,
      // The zoom controls sit at the bottom left: past the library when it reaches down that far.
      controlsLeft: (panel?.width && panel.bottom > window.innerHeight - 64 ? panel.right : sidebarRight) + 8
    }
  }, [])

  // The panels place themselves from the sidebar and the toolbar; when any of them opens, closes, moves or resizes,
  // the canvas measures them again so the drawing stays clear of them.
  const panelObserver = useRef<ResizeObserver | null>(null)
  const relayoutFrame = useRef(0)
  const scheduleRelayout = useCallback(() => {
    cancelAnimationFrame(relayoutFrame.current)
    relayoutFrame.current = requestAnimationFrame(() => canvasRef.current?.relayout())
  }, [])
  const trackLibrary = useCallback(
    (element: HTMLElement | null) => {
      libraryRef.current = element
      if (element) panelObserver.current?.observe(element)
      scheduleRelayout()
    },
    [scheduleRelayout]
  )
  const trackInspector = useCallback(
    (element: HTMLElement | null) => {
      inspectorRef.current = element
      if (element) panelObserver.current?.observe(element)
      scheduleRelayout()
    },
    [scheduleRelayout]
  )
  useEffect(() => {
    const resize = new ResizeObserver(scheduleRelayout)
    panelObserver.current = resize
    for (const element of [libraryRef.current, inspectorRef.current, document.querySelector('[data-workflow-toolbar]')])
      if (element) resize.observe(element)
    const shell = document.querySelector('[data-slot="protected-shell"]')
    const sidebar = new MutationObserver(scheduleRelayout)
    if (shell) sidebar.observe(shell, { attributes: true, attributeFilter: ['data-sidebar-collapsed'] })
    window.addEventListener('resize', scheduleRelayout)
    return () => {
      cancelAnimationFrame(relayoutFrame.current)
      resize.disconnect()
      panelObserver.current = null
      sidebar.disconnect()
      window.removeEventListener('resize', scheduleRelayout)
    }
  }, [scheduleRelayout])

  // The inspector's menu repeats the card toolbar's actions, which touch screens hide.
  const selectedListLength = selectedLocation
    ? movableLength(stepListById(safeSteps, selectedLocation.listId) ?? [])
    : 0
  const stepActions: StepMenuActions | undefined =
    selectedStep && selectedLocation
      ? {
          canMoveUp: selectedLocation.index > 0,
          canMoveDown: selectedLocation.index < selectedListLength - 1,
          onMove: offset => moveStep(selectedLocation.listId, selectedStep.clientKey, offset),
          onDuplicate: () =>
            insertStep(
              { listId: selectedLocation.listId, index: selectedLocation.index + 1 },
              cloneAutomationStep(selectedStep, safeSteps)
            ),
          onDelete: () => {
            deleteStep(selectedStep.clientKey)
            // A phone's sheet closes with its step instead of jumping to another one.
            setInspectorOpen(false)
          }
        }
      : undefined

  const warning = problems.some(problem => isWarning(problem, tried))
  const ProblemsIcon = warning ? IconAlertTriangle : IconListCheck
  const startContent = (
    <div className='grid gap-6'>
      {header}
      <WorkflowLastRunSummary />
      <div data-workflow-inputs=''>
        <WorkflowInputSettings steps={safeSteps} />
      </div>
      <TellMeSetting />
    </div>
  )

  return (
    <StepNamesContext value={stepNames}>
      <div
        ref={workspaceRef}
        tabIndex={-1}
        className={className}
      >
        <span
          className='sr-only'
          role='status'
        >
          {announcement}
        </span>
        <div className='relative -mx-(--page-inline-gutter) grid min-w-0 xl:contents'>
          {desktopQuery === null ? null : (
            <StepPlaceProvider place={places.get(libraryInsert.listId)}>
              <WorkflowStepLibrary
                isDesktop={isDesktop}
                commands={commands}
                panelRef={trackLibrary}
                drawerOpen={libraryDrawerOpen}
                onDrawerOpenChange={setLibraryDrawerOpen}
                onAdd={choice => insertChoice(libraryInsert, choice)}
              />
            </StepPlaceProvider>
          )}
          {/* Wider screens have the library beside the canvas and the zoom controls on it. */}
          <PageBarAction
            place='section'
            icon={IconPlus}
            label={t('canvas.addStep')}
            onClick={() => setLibraryDrawerOpen(true)}
          />
          <PageBarAction
            place='section'
            icon={IconFocusCentered}
            label={t('canvas.fit')}
            onClick={() => canvasRef.current?.fit()}
          />
          {hasInvalidSteps || problems.length > 0 ? (
            <div
              className={cn(
                'pointer-events-none absolute inset-x-0 top-3 z-20 grid justify-items-center gap-2 px-2 xl:fixed',
                'xl:top-[calc(var(--workflow-toolbar-height)+0.5rem)]',
                // Between the side panels that are open.
                libraryOpen
                  ? 'xl:left-[calc(var(--shell-sidebar-offset)+18.5rem)]'
                  : 'xl:left-[calc(var(--shell-sidebar-offset)+3.5rem)]',
                (startSelected || selectedStep) && 'xl:right-[calc(var(--workflow-inspector-width)+0.5rem)]'
              )}
            >
              {hasInvalidSteps ? (
                <p className='max-w-full truncate rounded-full bg-background px-3 py-1.5 text-sm text-warning shadow-control'>
                  {t('editor.invalidStepsHidden')}
                </p>
              ) : null}
              {problems.length > 0 && onShowProblems ? (
                // Wider screens have it in the toolbar.
                <button
                  type='button'
                  className={cn(
                    'pointer-events-auto inline-flex min-h-9 max-w-full items-center gap-2 rounded-full border border-surface-border bg-background px-3 text-sm shadow-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden touch:min-h-11',
                    warning && 'text-warning'
                  )}
                  onClick={onShowProblems}
                >
                  <ProblemsIcon
                    aria-hidden
                    className='size-4 shrink-0'
                  />
                  {tProblems('count', { count: problems.length })}
                </button>
              ) : null}
            </div>
          ) : null}
          {emptyOffer && safeSteps.length === 0 ? (
            <div className='pointer-events-none absolute inset-x-0 bottom-8 z-20 px-4 *:pointer-events-auto max-lg:fixed max-lg:bottom-[calc(var(--console-bottom-inset)+6rem)] xl:fixed xl:bottom-10'>
              {emptyOffer}
            </div>
          ) : null}
          {/* On phones the canvas runs under the editor bar to the bottom of the screen. */}
          <div className='h-[calc(100dvh-var(--console-top-inset)-var(--console-bottom-inset)-var(--workflow-toolbar-height))] min-h-[24rem] min-w-0 max-lg:fixed max-lg:inset-x-0 max-lg:top-[calc(var(--console-top-inset)+var(--workflow-toolbar-height))] max-lg:bottom-0 max-lg:h-auto max-lg:min-h-0 xl:fixed xl:inset-0 xl:z-0 xl:h-auto xl:min-h-0'>
            {/* The first fit measures the panels around it, so it waits until they are known. */}
            {desktopQuery === null ? null : (
              <WorkflowCanvas
                steps={safeSteps}
                commands={commands}
                commandByUses={commandByUses}
                selectedStepKey={selectedStepKey}
                places={places}
                startChips={startChips}
                onSelectStep={selectStep}
                onStepChange={updateStep}
                onDeleteStep={deleteStep}
                onMoveStep={moveStep}
                onInsertStep={insertStep}
                onInsertChoice={insertChoice}
                getInsets={canvasInsets}
                canvasRef={canvasRef}
              />
            )}
          </div>
          <div
            id={inspectorId}
            className={cn(
              'contents xl:fixed xl:right-2 xl:z-30 xl:block xl:w-(--workflow-inspector-width)',
              'xl:top-[calc(var(--workflow-toolbar-height)+0.5rem)]'
            )}
          >
            <StepPlaceProvider place={selectedLocation ? places.get(selectedLocation.listId) : undefined}>
              <AutomationStepInspector
                panelRef={trackInspector}
                step={startSelected ? null : selectedStep}
                startSelected={startSelected}
                startContent={startContent}
                mobileOpen={inspectorOpen}
                returnFocus={returnFocus}
                rootSteps={safeSteps}
                commands={commands}
                commandByUses={commandByUses}
                canTry={canTry}
                yamlStepKey={yamlStepKey}
                onYamlStepKeyChange={onYamlStepKeyChange}
                onChange={nextStep => {
                  if (!selectedLocation) return
                  updateStep(selectedLocation.listId, selectedLocation.index, nextStep)
                }}
                onUseMachine={() => {
                  if (selectedLocation)
                    insertChoice({ listId: selectedLocation.listId, index: selectedLocation.index + 1 }, 'machines')
                }}
                onSelectStep={selectStep}
                onClose={() => setInspectorOpen(false)}
                stepActions={stepActions}
                onDismiss={() => selectStep(null)}
              />
            </StepPlaceProvider>
          </div>
        </div>
      </div>
    </StepNamesContext>
  )
}
