import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { StateView } from '@/shared/ui/state-view'
import { AssistantFacts } from '../assistant-facts'
import { AssistantLogo } from '../assistant-logo'
import { DisconnectAssistant } from '../disconnect-assistant'
import { useAssistantTexts } from '../use-assistant-texts'
import type { AssistantSummary, OwnedAssistant } from '@/shared/contracts/assistant'

const rowClassName = 'relative flex min-w-0 items-center gap-4 px-6 py-4 max-sm:px-4'
const factsClassName = 'flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-muted touch:text-sm/5'

const Panel = ({ label, loading, children }: { label: string; loading?: boolean; children: ReactNode }) => (
  <ul
    aria-label={label}
    aria-busy={loading || undefined}
    className={cn(panelSurfaceClassName, 'min-w-0 divide-y divide-surface-border/45 border-0')}
  >
    {children}
  </ul>
)

const Row = ({
  assistant,
  name,
  owner,
  children
}: {
  assistant: AssistantSummary
  name: ReactNode
  owner?: string
  children?: ReactNode
}) => {
  const texts = useAssistantTexts()
  const access = texts.access(assistant)
  return (
    <li className={cn(rowClassName, 'first:rounded-t-panel last:rounded-b-panel has-[a]:hover:bg-surface-band')}>
      <AssistantLogo tool={assistant.tool} />
      <div className='grid min-w-0 flex-1 gap-1'>
        <p className='text-sm leading-5 font-medium [overflow-wrap:anywhere] touch:text-base/6'>{name}</p>
        <div className={factsClassName}>
          {owner ? <span>{owner}</span> : null}
          <span className='sm:hidden'>{access}</span>
          <AssistantFacts assistant={assistant} />
        </div>
      </div>
      <span className='shrink-0 text-sm text-foreground-muted max-sm:hidden'>{access}</span>
      {children}
    </li>
  )
}

/** The assistants of the person at the browser. Each leads to its own page. */
export const OwnAssistants = ({ assistants }: { assistants: readonly AssistantSummary[] }) => {
  const t = useTranslations('settingsAssistants.list')
  return (
    <Panel label={t('own')}>
      {assistants.map(assistant => (
        <Row
          key={assistant.id}
          assistant={assistant}
          name={
            <Link
              href={pagePath('/automations/mcp/[assistantId]', { assistantId: assistant.id })}
              className='rounded-control after:absolute after:inset-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
            >
              {assistant.name}
            </Link>
          }
        />
      ))}
    </Panel>
  )
}

/** The assistants of all accounts, for administrators. What one may do stays the choice of its owner. */
export const EveryAssistant = ({ assistants }: { assistants: readonly OwnedAssistant[] }) => {
  const t = useTranslations('settingsAssistants.list')
  const router = useRouter()
  const [selected, setSelected] = useState<OwnedAssistant | null>(null)
  if (assistants.length === 0)
    return (
      <StateView
        kind='empty'
        scope='grid'
        icon={null}
        headingLevel={2}
        title={t('noneOfAnyone')}
      />
    )
  return (
    <>
      <Panel label={t('everyone')}>
        {assistants.map(assistant => (
          <Row
            key={assistant.id}
            assistant={assistant}
            owner={assistant.owner.name}
            name={assistant.name}
          >
            <Button
              type='button'
              variant='danger-ghost'
              aria-label={t('disconnectOf', { name: assistant.name, owner: assistant.owner.name })}
              onClick={() => setSelected(assistant)}
            >
              {t('disconnect')}
            </Button>
          </Row>
        ))}
      </Panel>
      <DisconnectAssistant
        assistant={selected}
        onDisconnected={() => router.refresh()}
        onClose={() => setSelected(null)}
      />
    </>
  )
}

export const AssistantsLoading = ({ label }: { label: string }) => (
  <Panel
    label={label}
    loading
  >
    {['first', 'second', 'third'].map(row => (
      <li
        key={row}
        className={rowClassName}
      >
        <Skeleton className='size-8 shrink-0' />
        <div className='grid min-w-0 flex-1 gap-2'>
          <Skeleton className='h-4 w-40 max-w-full' />
          <Skeleton className='h-3 w-64 max-w-full' />
        </div>
        <Skeleton className='h-4 w-24 shrink-0 max-sm:hidden' />
      </li>
    ))}
  </Panel>
)
