import { Badge } from '@/components/ui/badge'
import { Notice } from '@/components/ui/notice'
import { formatUtcDate, formatUtcTime } from '@/lib/format'
import { aiBillingIssueLabel } from '@/shared/model/ai/ai-billing-issue'
import type { AutomationAiProvider } from '@/shared/contracts/ai-provider'

type BillingIssue = NonNullable<AutomationAiProvider['billingIssue']>

export const ProviderBillingIssueBadge = ({ issue }: { issue: BillingIssue }) => (
  <Badge
    variant='danger'
    className='w-fit'
  >
    {aiBillingIssueLabel(issue.code)}
  </Badge>
)

export const ProviderBillingIssueNotice = ({ issue }: { issue: BillingIssue }) => (
  <Notice
    tone='danger'
    title={aiBillingIssueLabel(issue.code)}
    description={
      <>
        OpenAI rejected a model request on{' '}
        <time dateTime={issue.observedAt}>
          {formatUtcDate(issue.observedAt)} at {formatUtcTime(issue.observedAt)} UTC
        </time>
        .
      </>
    }
  />
)
