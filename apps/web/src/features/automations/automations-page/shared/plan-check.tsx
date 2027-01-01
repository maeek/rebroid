'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { getBff } from '@/lib/http/bff'
import type { PlannedWorkflowCheck } from '@/shared/contracts/workflow-steps'

type Trigger = 'schedule' | 'webhook'
type Problems = PlannedWorkflowCheck['problems']

const none: Problems = []

/**
 * Why a workflow cannot run on a schedule or through a webhook, before somebody saves one. Without an answer it says
 * nothing, because saving asks again.
 */
export const usePlanProblems = (workflowId: string | undefined, trigger: Trigger): Problems =>
  useQuery({
    queryKey: ['workflow-plan-check', workflowId, trigger],
    queryFn: ({ signal }) =>
      getBff<PlannedWorkflowCheck>(
        `/api/bff/automations/workflows/${encodeURIComponent(workflowId ?? '')}/plan-check?trigger=${trigger}`,
        signal
      ),
    enabled: Boolean(workflowId),
    retry: false
  }).data?.problems ?? none

export const PlanProblems = ({ problems, trigger }: { problems: Problems; trigger: Trigger }) => {
  const t = useTranslations('automationTriggers.planProblems')
  if (problems.length === 0) return null
  return (
    <Notice
      tone='warning'
      title={t(trigger)}
      description={
        <ul className='grid gap-1'>
          {problems.map(({ step, message }) => (
            <li key={`${step}:${message}`}>{step === null ? message : t('step', { step, message })}</li>
          ))}
        </ul>
      }
    />
  )
}
