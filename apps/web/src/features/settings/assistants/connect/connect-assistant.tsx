import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { IconBraces, IconBrandClaude, IconBrandOpenai } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { CopyButton } from '@/components/ui/copy-button'
import { Skeleton } from '@/components/ui/skeleton'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsBlock, SettingsItem } from '@/shared/ui/settings/settings-layout'
import { GenerateTokenDialog } from '../../security/ui/generate-token-dialog'
import { assistantSetup, assistantTools, tokenPlaceholder, type AssistantTool } from './assistant-setup'
import { McpAddress, useMcpAddress } from './mcp-address'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

const coveredToken = '••••••••'

/** The logos keep their color, chosen or not. The braces stand for a tool without one. */
const logos: Record<AssistantTool, ReactNode> = {
  claudeCode: (
    <IconBrandClaude
      className='size-8'
      color='#d97757'
    />
  ),
  codex: (
    <IconBrandOpenai
      className='size-8 text-foreground'
      stroke={1.5}
    />
  ),
  other: (
    <IconBraces
      className='size-8 text-foreground-muted'
      stroke={1.5}
    />
  )
}

/** How new tokens of the account can be made. */
export type TokenOffer = { scopes: ApiTokenScope[]; maxExpiryDays: number }

/** The setup of an AI tool: the token that it signs in with, what to paste where, and the address. */
export const ConnectAssistant = ({
  tokenOffer,
  token,
  onToken,
  loading,
  takesFocus = false
}: {
  tokenOffer: TokenOffer
  /** One that was generated here, so that what a person copies is complete. */
  token: string
  onToken: (token: string) => void
  loading: boolean
  /** It replaces the button that had the focus. */
  takesFocus?: boolean
}) => {
  const t = useTranslations('settingsAssistants.connect')
  const address = useMcpAddress()
  const [tool, setTool] = useState<AssistantTool>('claudeCode')
  const container = useRef<HTMLDivElement>(null)
  const focusTools = useEffectEvent(() => {
    if (!takesFocus || document.activeElement !== document.body) return
    container.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus()
  })
  useEffect(() => focusTools(), [])
  const hints = [
    token ? undefined : t('placeholder', { placeholder: tokenPlaceholder }),
    tool === 'other' ? t('otherKeys') : undefined
  ].filter(Boolean)

  return (
    <div
      ref={container}
      className='@container/assistants grid min-w-0 gap-3'
    >
      <ChoiceTiles
        label={t('tool')}
        value={tool}
        onValueChange={setTool}
        options={assistantTools.map(value => ({
          value,
          title: t(`tools.${value}`),
          detail: t(`details.${value}`),
          // The wrapper keeps the size and color of the logo, which a bare icon takes from the tile.
          leading: <span>{logos[value]}</span>
        }))}
        className='@min-[40rem]/assistants:grid-cols-3'
      />
      <section
        aria-label={t('setup')}
        className={cn(
          panelSurfaceClassName,
          '@container/settings-panel min-w-0 divide-y divide-surface-border/45 border-0'
        )}
      >
        <SettingsItem
          title={t('token')}
          description={
            token
              ? t('tokenReady')
              : t.rich('tokenHint', {
                  link: chunks => <ResourceLink href={pagePath('/account/security')}>{chunks}</ResourceLink>
                })
          }
        >
          {token ? (
            <CopyButton
              value={token}
              label={t('copyToken')}
            />
          ) : (
            <fieldset disabled={loading}>
              <GenerateTokenDialog
                scopes={tokenOffer.scopes}
                maxExpiryDays={tokenOffer.maxExpiryDays}
                firstPreset='assistant'
                showsCredential={false}
                onGenerated={onToken}
              />
            </fieldset>
          )}
        </SettingsItem>
        <SettingsBlock className='grid gap-3'>
          <div className='flex min-w-0 items-start justify-between gap-4'>
            <div className='grid min-w-0 gap-1'>
              <p className='text-sm leading-5 font-medium [overflow-wrap:anywhere] touch:text-base/6'>
                {t(`places.${tool}`)}
              </p>
              {hints.length > 0 ? (
                <p className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>{hints.join(' ')}</p>
              ) : null}
            </div>
            <CopyButton
              value={assistantSetup(tool, address, token || tokenPlaceholder)}
              label={t('copy')}
              aria-label={t('copySetup')}
              disabled={!address}
            />
          </div>
          <pre className='m-0 min-w-0 rounded-control bg-surface-band px-4 py-3 font-mono text-sm whitespace-pre-wrap [overflow-wrap:anywhere]'>
            {address ? (
              <code>{assistantSetup(tool, address, token ? coveredToken : tokenPlaceholder)}</code>
            ) : (
              <Skeleton
                as='span'
                className='block h-5'
              />
            )}
          </pre>
        </SettingsBlock>
        <SettingsItem title={t('address')}>
          <McpAddress address={address} />
        </SettingsItem>
      </section>
    </div>
  )
}
