'use client'

import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { IconFlask, IconPlayerRecord } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { usePathname, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AppAutomationRunAction } from '@/features/applications/viewer/actions/app-automation-run-action'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { withQuery } from '@/shared/navigation/path'
import { useWorkflowStepTools, type WorkflowStepToolsTarget } from '@/shared/ui/automation/workflow-step-tools'
import { AppWorkflowRunDetails } from './app-workflow-run-details'
import { AppWorkflowRunHistory } from './app-workflow-run-history'
import { RunHistoryBackButton } from './run-history-back-button'
import type { ApplicationWorkflowRun } from '@/shared/contracts/application-workflow-history'
import type { Route } from 'next'

type WorkflowsMode = 'runs' | 'try' | 'record'
type StepToolMode = Exclude<WorkflowsMode, 'runs'>

const stepToolModes = [
  { mode: 'record', label: 'Record steps', Icon: IconPlayerRecord },
  { mode: 'try', label: 'Try a step', Icon: IconFlask }
] as const

/** Icon buttons beside the run history's own actions that open the step tools in place of the history. */
const StepToolButtons = ({
  onOpen,
  openerRef
}: {
  onOpen: (mode: StepToolMode) => void
  openerRef: (mode: StepToolMode) => Ref<HTMLButtonElement>
}) =>
  stepToolModes.map(({ mode, label, Icon }) => (
    <Tooltip key={mode}>
      <TooltipTrigger asChild>
        <Button
          ref={openerRef(mode)}
          type='button'
          variant='secondary'
          size='icon-md'
          className='max-sm:size-(--page-header-control-visual-size) max-sm:min-w-(--page-header-control-visual-size)'
          aria-label={label}
          onClick={() => onOpen(mode)}
        >
          <Icon
            aria-hidden
            className='size-4'
          />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  ))

export function AppWorkflowsSection({
  appId,
  canViewFullTrace,
  launch,
  stepTarget
}: {
  appId: string
  canViewFullTrace: boolean
  launch?: ReactNode
  /** Where single steps are tried; omitted when the account may not edit workflows. */
  stepTarget?: Omit<WorkflowStepToolsTarget, 'deviceId'>
}) {
  const stepTools = useWorkflowStepTools()
  const [mode, setMode] = useState<WorkflowsMode>('runs')
  // Each Run again opens a fresh run dialog for that workflow.
  const [relaunch, setRelaunch] = useState<{ workflowId: string; count: number }>()
  const pathname = usePathname()
  const search = useSearchParams()
  const runId = search.get('run')
  const queryClient = useQueryClient()
  const backRef = useRef<HTMLButtonElement>(null)
  const historyRef = useRef<HTMLDivElement>(null)
  const previousRunRef = useRef<string | null>(null)
  const modeBackRef = useRef<HTMLButtonElement>(null)
  const modeOpeners = useRef<Partial<Record<StepToolMode, HTMLButtonElement | null>>>({})
  // The step tool that was open last, so returning to runs puts focus back on the button that opened it.
  const closedModeRef = useRef<StepToolMode | null>(null)
  const endpoint = `/api/bff/devices/${encodeURIComponent(appId)}/workflow-runs`
  const href = (id: string | null) => {
    const query = new URLSearchParams(search)
    query.delete('launchWorkflow')
    if (id) query.set('run', id)
    else query.delete('run')
    return withQuery(pathname as Route, query)
  }
  const selectRun = (id: string) => {
    afterClosingBackEntry(() => {
      window.history.pushState({ rebroidRunHistory: href(null) }, '', href(id))
    })
  }

  const returnToHistory = () => {
    const destination = href(null)
    const state = window.history.state as { rebroidRunHistory?: string } | null
    if (state?.rebroidRunHistory === destination) window.history.back()
    else window.history.replaceState(null, '', destination)
  }

  useEffect(() => {
    const previousRun = previousRunRef.current
    previousRunRef.current = runId
    if (runId) backRef.current?.focus()
    else if (previousRun) {
      const link = Array.from(
        historyRef.current?.querySelectorAll<HTMLAnchorElement>('[data-workflow-run]') ?? []
      ).find(item => item.dataset.workflowRun === previousRun)
      ;(link ?? historyRef.current)?.focus()
    }
  }, [runId])

  const canTrySteps = Boolean(stepTools && stepTarget)
  const shownMode = canTrySteps && !runId ? mode : 'runs'

  useEffect(() => {
    if (shownMode !== 'runs') {
      modeBackRef.current?.focus()
      return
    }
    const closedMode = closedModeRef.current
    closedModeRef.current = null
    if (closedMode) modeOpeners.current[closedMode]?.focus()
  }, [shownMode])

  const returnToRuns = () => {
    if (mode !== 'runs') closedModeRef.current = mode
    setMode('runs')
  }

  return (
    <div className='grid min-w-0 gap-3'>
      {shownMode !== 'runs' ? (
        <RunHistoryBackButton
          ref={modeBackRef}
          onClick={returnToRuns}
        />
      ) : null}
      {shownMode === 'try' && stepTools && stepTarget ? (
        <stepTools.TrySteps
          deviceId={appId}
          {...stepTarget}
        />
      ) : null}
      {shownMode === 'record' && stepTools && stepTarget ? (
        <stepTools.RecordSteps
          deviceId={appId}
          {...stepTarget}
        />
      ) : null}
      <div
        ref={historyRef}
        tabIndex={-1}
        hidden={Boolean(runId) || shownMode !== 'runs'}
      >
        <AppWorkflowRunHistory
          endpoint={endpoint}
          enabled={!runId}
          href={href}
          onOpen={selectRun}
          tools={
            canTrySteps ? (
              <StepToolButtons
                onOpen={setMode}
                openerRef={toolMode => node => {
                  modeOpeners.current[toolMode] = node
                }}
              />
            ) : null
          }
          launch={
            launch === undefined ? (
              <AppAutomationRunAction
                key={relaunch?.count ?? 0}
                initialWorkflowId={
                  runId ? undefined : (relaunch?.workflowId ?? search.get('launchWorkflow') ?? undefined)
                }
                onRunStarted={(run, workflowName) => {
                  queryClient.setQueryData<ApplicationWorkflowRun>(['application-workflow-run', endpoint, run.id], {
                    ...run,
                    stepResults: [],
                    automationName: workflowName
                  })
                  selectRun(run.id)
                  void queryClient.invalidateQueries({
                    queryKey: ['application-workflow-runs', endpoint],
                    refetchType: 'none'
                  })
                }}
              />
            ) : (
              launch
            )
          }
        />
      </div>
      {runId ? (
        <>
          <RunHistoryBackButton
            ref={backRef}
            onClick={returnToHistory}
          />
          <AppWorkflowRunDetails
            key={runId}
            canViewFullTrace={canViewFullTrace}
            endpoint={endpoint}
            runId={runId}
            href={href}
            onOpenRun={selectRun}
            onRunAgain={
              launch === undefined
                ? workflowId => {
                    setRelaunch(current => ({ workflowId, count: (current?.count ?? 0) + 1 }))
                    returnToHistory()
                  }
                : undefined
            }
          />
        </>
      ) : null}
    </div>
  )
}
