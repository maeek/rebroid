import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import type { StepReferenceIssues, StepReferenceIssueField } from './automation-step-reference-issues'

/** A broken reference as one sentence without markup, in the active language. */
export const useIssueText = () => {
  const t = useTranslations('automationSteps.inspector.issues')
  return useCallback(
    ({ field, reference, reason }: StepReferenceIssues['issues'][number]) =>
      t('plain', {
        field: fieldText(t, field),
        reference,
        reason:
          reason.kind === 'wrongInputType'
            ? t('reason.wrongInputType', { type: reason.type })
            : t(`reason.${reason.kind}`)
      }),
    [t]
  )
}

const fieldText = (
  t: ReturnType<typeof useTranslations<'automationSteps.inspector.issues'>>,
  field: StepReferenceIssueField
) => {
  switch (field.kind) {
    case 'source':
      return t('field.source', { key: field.key })
    case 'ruleValue':
    case 'ruleComparison':
      return t(`field.${field.kind}`, { group: field.group, rule: field.rule })
    default:
      return t(`field.${field.kind}`)
  }
}
