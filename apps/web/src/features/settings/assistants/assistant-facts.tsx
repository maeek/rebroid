import { useTranslations } from 'next-intl'
import { useMinuteClock } from '@/hooks/use-minute-clock'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import type { AssistantSummary } from '@/shared/contracts/assistant'

const Time = ({ value }: { value: number }) => (
  <DateTimeValue
    compact
    value={new Date(value).toISOString()}
  />
)

/** When an assistant last connected, and until when it can. */
export const AssistantFacts = ({ assistant }: { assistant: AssistantSummary }) => {
  const t = useTranslations('settingsAssistants.list')
  const now = useMinuteClock()
  const { lastUsedAt, expiresAt } = assistant
  const expired = now !== null && expiresAt <= now
  return (
    <>
      <span>
        {lastUsedAt === null ? t('neverUsed') : t.rich('lastUsed', { time: () => <Time value={lastUsedAt} /> })}
      </span>
      <span className={expired ? 'text-warning' : undefined}>
        {t.rich(expired ? 'expired' : 'expires', { time: () => <Time value={expiresAt} /> })}
      </span>
    </>
  )
}
