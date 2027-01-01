'use client'

import { useContext, useState } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { MutationButton } from '@/components/ui/mutation-button'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { tryManagementStepAction } from '@/server/automations/act/try-step-action'
import { runAutomationStepAction } from '@/server/orchestrator/automations/automation-run-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { machineTarget, workflowMachineKey } from '@/shared/model/workflows/workflow-machine'
import {
  canRunOnMachine,
  NoMachines,
  useWorkflowRunTargets,
  WorkflowTargetField
} from '@/shared/ui/automation/workflow-target-field'
import { JsonViewer } from '@/shared/ui/json-viewer'
import { isFinishedStepRun } from '../../../step-trial/step-trial-model'
import { normalizeActionInput } from '../../actions/action-registry'
import { missingValues, useStepSummary } from '../../actions/management/step-summary'
import { canLoseData } from '../../editor/problems/use-data-loss'
import { parseStepInput } from '../shared/automation-step-utils'
import { DataLossMark } from '../shared/data-loss-mark'
import { visitBindings } from '../shared/step-bindings'
import { WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { useStepProblems } from '../shared/workflow-problems-context'
import type { AutomationActionStepForm } from '../../editor/step-form'
import type { AutomationRun, WorkflowRunMachine } from '@/shared/contracts/automation'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const pollMs = 500
const sectionClassName = 'grid gap-3 border-t border-surface-border/60 pt-4'

/** Why a step cannot run on its own, or null. */
const useBlockedBy = (step: AutomationActionStepForm, command: WorkflowCommand) => {
  const { problems } = useStepProblems(step.clientKey)
  let bound = false
  visitBindings(parseStepInput(step), () => {
    bound = true
  })
  if (bound) return 'bound' as const
  const blocking = problems.some(({ blocksSave }) => blocksSave)
  return blocking || missingValues(step, command).length > 0 ? ('missing' as const) : null
}

/** Runs the one step with the values that are written in it, to see what it does and what it gives. */
export function TryStep({
  step,
  command,
  title
}: {
  step: AutomationActionStepForm
  command: WorkflowCommand
  title: string
}) {
  const t = useTranslations('automationSteps.tryStep')
  const type = useContext(WorkflowMachineTypeContext) ?? null
  const blockedBy = useBlockedBy(step, command)
  const [result, setResult] = useState<Record<string, unknown> | null>(null)
  // A step that works on no machine and manages nothing only matters inside of a workflow.
  const onMachine = !command.management && command.needs.length > 0 && type !== null && type !== 'docker'
  if ((!command.management && !onMachine) || command.unavailable) return null
  if (command.onlyInRun)
    return (
      <section className={sectionClassName}>
        <p className='text-xs text-pretty text-foreground-muted'>{t('onlyInRun')}</p>
      </section>
    )
  return (
    <section className={sectionClassName}>
      {command.management ? (
        <TryManagementStep
          step={step}
          command={command}
          title={title}
          disabled={blockedBy !== null}
          onResult={setResult}
        />
      ) : (
        <TryOnMachine
          step={step}
          command={command}
          type={type as WorkflowMachineType}
          title={title}
          disabled={blockedBy !== null}
          onResult={setResult}
        />
      )}
      {blockedBy ? <p className='text-xs text-pretty text-foreground-muted'>{t(`blocked.${blockedBy}`)}</p> : null}
      {result && Object.keys(result).length > 0 ? (
        <JsonViewer
          title={t('result')}
          value={result}
        />
      ) : null}
    </section>
  )
}

type TrialProps = {
  step: AutomationActionStepForm
  command: WorkflowCommand
  title: string
  disabled: boolean
  onResult: (outputs: Record<string, unknown> | null) => void
}

/** A step that reads runs at once. One that changes something says what before. */
function TryManagementStep({ step, command, title, disabled, onResult }: TrialProps) {
  const t = useTranslations('automationSteps.tryStep')
  const summaryOf = useStepSummary()
  const { run, pending } = useAction()
  const [asking, setAsking] = useState(false)
  const reads = command.management?.reads ?? false
  const object = summaryOf(step, command)
    .object?.map(({ text }) => text)
    .join('')
  const start = () =>
    run(
      async () => {
        onResult(null)
        const { outputs, found } = unwrapActionResult(
          await tryManagementStepAction({ uses: step.uses, with: parseStepInput(step) })
        )
        onResult(outputs)
        setAsking(false)
        toast({
          title: found === undefined ? t('done', { step: title }) : t('found', { count: found }),
          variant: 'success'
        })
      },
      { failed: t('failed') }
    )
  return (
    <>
      <MutationButton
        variant='secondary'
        className='w-fit'
        pending={pending && !asking}
        pendingLabel={t('trying')}
        disabled={disabled}
        onClick={() => {
          if (reads) void start()
          else setAsking(true)
        }}
      >
        <IconPlayerPlay aria-hidden />
        {t('try')}
      </MutationButton>
      <ConfirmMutationDialog
        open={asking}
        tone={command.losesData ? 'danger' : 'warning'}
        title={t('confirmTitle', { step: title })}
        description={object ? t('confirmObject', { object }) : t('confirm')}
        confirmLabel={t('tryNow')}
        pending={pending}
        pendingLabel={t('trying')}
        onConfirm={() => void start()}
        onOpenChange={setAsking}
      >
        {command.losesData ? <DataLossMark /> : null}
      </ConfirmMutationDialog>
    </>
  )
}

const trialTarget = (machine: WorkflowRunMachine) => {
  const target = machineTarget(machine)
  if (target.kind === 'device') return { targetDeviceId: target.id }
  return target.kind === 'container' ? null : { target }
}

/** Asks for the machine, then follows the run of the step. */
function TryOnMachine({ step, command, type, title, disabled, onResult }: TrialProps & { type: WorkflowMachineType }) {
  const t = useTranslations('automationSteps.tryStep')
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState('')
  const { run, pending } = useAction()
  const options = useWorkflowRunTargets(open ? { type } : null)
  const machine = options.data?.targets.find(
    candidate => workflowMachineKey(candidate) === choice && canRunOnMachine(candidate, type)
  )
  const target = machine && trialTarget(machine)
  const start = () =>
    run(
      async () => {
        if (!target) return
        onResult(null)
        const input = normalizeActionInput(step.uses, parseStepInput(step))
        const { timeoutMs } = step
        let current = unwrapActionResult(
          await runAutomationStepAction({ ...target, uses: step.uses, with: input, ...(timeoutMs && { timeoutMs }) })
        )
        setOpen(false)
        while (!isFinishedStepRun(current)) {
          await new Promise(resolve => setTimeout(resolve, pollMs))
          current = await getBff<AutomationRun>(`/api/bff/automations/step-runs/${encodeURIComponent(current.id)}`)
        }
        const [result] = current.stepResults
        if (result?.output) onResult(result.output)
        const error = result?.error ?? current.error
        toast(
          current.status === 'success'
            ? { title: t('done', { step: title }), variant: 'success' }
            : { title: t('failed'), description: error ?? undefined, variant: 'danger' }
        )
      },
      { failed: t('failed') }
    )
  return (
    <>
      <MutationButton
        variant='secondary'
        className='w-fit'
        pending={pending}
        pendingLabel={t('trying')}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <IconPlayerPlay aria-hidden />
        {t('try')}
      </MutationButton>
      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
      >
        <ResponsiveDialogContent>
          <ResponsiveDialogBody>
            <ResponsiveDialogTitle>{t('confirmTitle', { step: title })}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('onMachine')}</ResponsiveDialogDescription>
            <WorkflowTargetField
              options={options}
              type={type}
              value={machine ? choice : ''}
              onValueChange={setChoice}
              empty={<NoMachines type={type} />}
            />
            {canLoseData(command, type) ? <DataLossMark /> : null}
            <DialogActions
              submitLabel={t('tryNow')}
              disabled={!target || pending}
              onSubmit={() => void start()}
            />
          </ResponsiveDialogBody>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  )
}
