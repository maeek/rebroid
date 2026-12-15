import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Notice } from '@/components/ui/notice'
import { useFormatters } from '@/lib/use-formatters'
import { useAiModelLabels } from '@/shared/ui/ai/use-ai-model-labels'
import type { AutomationAiProvider } from '@/shared/contracts/ai-provider'

type BillingIssue = NonNullable<AutomationAiProvider['billingIssue']>

export const ProviderBillingIssueBadge = ({ issue }: { issue: BillingIssue }) => {
  const labels = useAiModelLabels()
  return (
    <Badge
      variant='danger'
      className='w-fit'
    >
      {labels.billingIssue(issue.code)}
    </Badge>
  )
}

export const ProviderBillingIssueNotice = ({ issue }: { issue: BillingIssue }) => {
  const labels = useAiModelLabels()
  const t = useTranslations('settingsOrchestrator.ai.billing')
  const formatters = useFormatters()
  return (
    <Notice
      tone='danger'
      title={labels.billingIssue(issue.code)}
      description={t.rich('rejected', {
        date: formatters.dateTime(issue.observedAt),
        time: chunks => <time dateTime={issue.observedAt}>{chunks}</time>
      })}
    />
  )
}
