import type { OpenAiBillingIssue } from '@/shared/contracts/ai-provider'

const labels: Record<OpenAiBillingIssue['code'], string> = {
  credit_balance_exhausted: 'OpenAI credits exhausted',
  organization_spend_limit_exceeded: 'OpenAI organization spend limit reached',
  project_spend_limit_exceeded: 'OpenAI project spend limit reached',
  organization_usage_limit_exceeded: 'OpenAI organization usage limit reached',
  insufficient_quota: 'OpenAI quota exceeded'
}

/** What an OpenAI billing refusal means, in a few words. */
export const aiBillingIssueLabel = (code: OpenAiBillingIssue['code']) => labels[code]
