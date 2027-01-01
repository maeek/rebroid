import { useEffect, useMemo, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { permissionName } from '@/i18n/named-failure-values'
import { sendBff } from '@/lib/http/bff'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { stateKey } from '../../actions/machine/awaited-state-labels'
import { useManagementFieldLabel } from '../../steps/shared/management-field-label'
import { useIssueText } from '../../steps/shared/reference-issue-text'
import { blockingProblems, collectWorkflowProblems, type ProblemWords } from './workflow-problems'
import type { CheckedWorkflowYaml, WorkflowStepProblem } from '@/shared/contracts/workflow-steps'
import type { ManagementField } from '@rebroid/core/automation/management/action'

/** The words of problems in the active language. */
const useProblemWords = (): ProblemWords => {
  const tAll = useTranslations()
  const t = useTranslations('workflowEditorBlocks.problems')
  const tKinds = useTranslations('managementSteps.kind')
  const tUnavailable = useTranslations('managementSteps.unavailable')
  const tApk = useTranslations('automationActions.installApk')
  const tState = useTranslations('automationActions.waitForState')
  const format = useFormatter()
  const fieldLabel = useManagementFieldLabel()
  const issueText = useIssueText()
  return useMemo(
    () => ({
      missingField: (command, path) => {
        const field = fieldAt(command.management?.fields, path)
        if (field?.type === 'resource') return tKinds(`${field.kind}.choose`)
        if (command.uses === 'workflow.run' && path === 'workflow') return tKinds('workflow.choose')
        if (command.uses === 'android.installApk') return tApk(path === 'newestOf' ? 'chooseApp' : 'choose')
        return t('enter', { field: fieldLabel(command, path) })
      },
      missingPart: part => t(`part.${part}`),
      reference: issueText,
      unsupported: (type, { state }) => {
        if (type === null) return t('needsMachine')
        if (state === undefined) return t('wrongType', { type: machineTypeWord(type) })
        const key = stateKey(state)
        return t('wrongState', { state: key ? tState(key) : state })
      },
      refused: permissions =>
        t('needsPermission', { permissions: format.list(permissions.map(id => permissionName(tAll, id))) }),
      unavailable: ({ reason, detail }) => {
        if (reason === 'permission') return t('needsPermission', { permissions: permissionName(tAll, detail) })
        return tUnavailable(reason === 'feature' ? 'featureUnknown' : reason)
      },
      gone: label => t('gone', { name: label }),
      undecided: () => t('undecided'),
      question: (command, field) => t('enter', { field: fieldLabel(command, field) })
    }),
    [fieldLabel, format, issueText, t, tAll, tApk, tKinds, tState, tUnavailable]
  )
}

const fieldAt = (fields: Readonly<Record<string, ManagementField>> | undefined, path: string) => {
  let inside = fields
  let field: ManagementField | undefined
  for (const key of path.split('.')) {
    field = inside?.[key]
    inside = field?.type === 'object' ? field.fields : undefined
  }
  return field
}

type Input = Parameters<typeof collectWorkflowProblems>[0]

const noAnswer: readonly WorkflowStepProblem[] = []

/**
 * What the server says about a workflow in which nothing is missing. It knows the rights and the limits, so it finds
 * what this page cannot. Saving asks again, so an answer that does not come is nothing to report here.
 */
const useServerCheck = (yaml: string | null) => {
  const [answer, setAnswer] = useState<{ yaml: string; problems: WorkflowStepProblem[] } | null>(null)
  useEffect(() => {
    if (yaml === null || answer?.yaml === yaml) return
    let current = true
    const timeout = window.setTimeout(() => {
      void sendBff<CheckedWorkflowYaml>('/api/bff/automations/validate-yaml', { yaml })
        .then(({ valid, problems = [], errors }) => {
          if (!current) return
          const whole = valid ? [] : errors.map(message => ({ stepId: null, field: null, message }))
          setAnswer({ yaml, problems: problems.length > 0 ? problems : whole })
        })
        .catch(() => undefined)
    }, 900)
    return () => {
      current = false
      window.clearTimeout(timeout)
    }
  }, [answer, yaml])
  return answer && answer.yaml === yaml ? answer.problems : noAnswer
}

/** Everything that is left to do in the open workflow, in the order of its steps. */
export const useWorkflowProblems = (
  { steps, type, definition, commandByUses, refused, referenceIssues, gone, questions }: Omit<Input, 'checked'>,
  /** What the server checks, or null while there is nothing new to check. */
  yaml: string | null
) => {
  const words = useProblemWords()
  const found = useMemo(
    () =>
      collectWorkflowProblems(
        { steps, type, definition, commandByUses, refused, referenceIssues, gone, questions },
        words
      ),
    [steps, type, definition, commandByUses, refused, referenceIssues, gone, questions, words]
  )
  const checked = useServerCheck(blockingProblems(found).length === 0 ? yaml : null)
  return useMemo(
    () =>
      checked.length === 0
        ? found
        : collectWorkflowProblems(
            { steps, type, definition, commandByUses, refused, referenceIssues, gone, questions, checked },
            words
          ),
    [checked, found, steps, type, definition, commandByUses, refused, referenceIssues, gone, questions, words]
  )
}
