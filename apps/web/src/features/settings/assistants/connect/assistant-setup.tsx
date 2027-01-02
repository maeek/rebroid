import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { Skeleton } from '@/components/ui/skeleton'
import { useMcpAddress } from './mcp-address'
import { assistantSetup } from './setup-text'
import type { AssistantTool } from '@/shared/contracts/assistant'

const coveredToken = '••••••••'

/** The token and what to paste where. Both can be copied only while the page or the dialog is open. */
export const AssistantSetup = ({
  tool,
  token,
  renews = false
}: {
  tool: AssistantTool
  token: string
  renews?: boolean
}) => {
  const t = useTranslations('settingsAssistants.setup')
  const address = useMcpAddress()
  const hint = [t('once'), tool === 'other' ? t('otherKeys') : undefined].filter(Boolean).join(' ')
  return (
    <div className='grid min-w-0 gap-3'>
      <div className='grid min-w-0 gap-1'>
        <h2 className='text-sm leading-5 font-medium touch:text-base/6'>{t(`places.${tool}`)}</h2>
        <p className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>{hint}</p>
      </div>
      <pre className='m-0 min-w-0 rounded-control bg-surface-band px-4 py-3 font-mono text-sm whitespace-pre-wrap [overflow-wrap:anywhere]'>
        {address ? (
          <code>{assistantSetup(tool, address, coveredToken, renews)}</code>
        ) : (
          <Skeleton
            as='span'
            className='block h-5'
          />
        )}
      </pre>
      <div className='flex flex-wrap items-center gap-2'>
        <CopyButton
          variant='primary'
          value={assistantSetup(tool, address, token, renews)}
          label={t('copy')}
          disabled={!address}
        />
        <CopyButton
          value={token}
          label={t('copyToken')}
        />
      </div>
    </div>
  )
}
