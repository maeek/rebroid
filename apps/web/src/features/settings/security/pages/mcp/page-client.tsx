'use client'

import { useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { CopyButton } from '@/components/ui/copy-button'
import { Skeleton } from '@/components/ui/skeleton'
import { mcpPath, type ApiTokenScope } from '@/shared/contracts/api-token'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsBlock, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { GenerateTokenDialog } from '../../ui/generate-token-dialog'
import { AssistantArtwork } from './assistant-artwork'
import { assistantSetup, assistantTools, tokenPlaceholder, type AssistantTool } from './assistant-setup'

const coveredToken = '••••••••'

/** Empty until the browser shows the page. */
const useOrigin = () =>
  useSyncExternalStore(
    () => () => undefined,
    () => window.location.origin,
    () => ''
  )

export const McpPageClient = ({
  on,
  tokenScopes,
  tokenMaxExpiryDays,
  loading = false
}: {
  /** Whether the MCP server answers. */
  on: boolean
  tokenScopes: ApiTokenScope[]
  tokenMaxExpiryDays: number
  loading?: boolean
}) => {
  const t = useTranslations('settingsSecurity.mcp')
  const tServer = useTranslations('settingsSecurity.apiAccess.assistants')
  const origin = useOrigin()
  const [tool, setTool] = useState<AssistantTool>('claudeCode')
  // Kept in this page only, so that what a person copies is complete. Leaving the page forgets it.
  const [token, setToken] = useState('')
  const address = origin + mcpPath

  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page='/automations/mcp'
        description={t('description')}
      />
      <PageContent>
        <SettingsSections>
          {on ? (
            <>
              <SettingsSection title={t('connection.title')}>
                <SettingsItem title={t('connection.address')}>
                  {origin ? (
                    <span className='flex min-w-0 items-center gap-2'>
                      <code className='min-w-0 text-sm [overflow-wrap:anywhere]'>{address}</code>
                      <CopyButton
                        value={address}
                        label={t('connection.copyAddress')}
                      />
                    </span>
                  ) : (
                    <Skeleton className='h-6 w-56' />
                  )}
                </SettingsItem>
                <SettingsItem
                  title={t('connection.token')}
                  description={
                    token
                      ? t('connection.tokenReady')
                      : t.rich('connection.tokenHint', {
                          link: chunks => <ResourceLink href={pagePath('/account/security')}>{chunks}</ResourceLink>
                        })
                  }
                >
                  {token ? (
                    <CopyButton
                      value={token}
                      label={t('connection.copyToken')}
                    />
                  ) : (
                    <fieldset disabled={loading}>
                      <GenerateTokenDialog
                        scopes={tokenScopes}
                        maxExpiryDays={tokenMaxExpiryDays}
                        firstPreset='assistant'
                        showsCredential={false}
                        onGenerated={setToken}
                      />
                    </fieldset>
                  )}
                </SettingsItem>
              </SettingsSection>

              <SettingsSection
                title={t('setup.title')}
                description={token ? undefined : t('setup.placeholder', { placeholder: tokenPlaceholder })}
              >
                <SettingsBlock className='grid gap-4'>
                  <ChoiceTiles
                    label={t('setup.tool')}
                    value={tool}
                    onValueChange={setTool}
                    options={assistantTools.map(value => ({
                      value,
                      title: t(`setup.tools.${value}`),
                      detail: t(`setup.details.${value}`),
                      preview: <AssistantArtwork tool={value} />
                    }))}
                    className='@min-[44rem]/settings-panel:grid-cols-3'
                    previewClassName='h-28 bg-surface-band/60 py-2 @min-[44rem]/settings-panel:h-40'
                  />
                  <div className='min-w-0 rounded-control bg-surface-band'>
                    <div className='flex min-w-0 items-center justify-between gap-2 border-b border-surface-border/45 py-1.5 ps-4 pe-2'>
                      <span className='min-w-0 text-sm text-foreground-muted [overflow-wrap:anywhere]'>
                        {t(`setup.places.${tool}`)}
                      </span>
                      <CopyButton
                        value={assistantSetup(tool, address, token || tokenPlaceholder)}
                        label={t('setup.copy')}
                        disabled={!origin}
                      />
                    </div>
                    {origin ? (
                      <pre className='m-0 min-w-0 px-4 py-3 font-mono text-sm whitespace-pre-wrap [overflow-wrap:anywhere]'>
                        <code>{assistantSetup(tool, address, token ? coveredToken : tokenPlaceholder)}</code>
                      </pre>
                    ) : (
                      <Skeleton className='mx-4 my-3 h-5' />
                    )}
                  </div>
                </SettingsBlock>
              </SettingsSection>
            </>
          ) : (
            <SettingsSection title={t('connection.title')}>
              <SettingsItem
                title={tServer('server')}
                description={tServer.rich('off', {
                  link: chunks => <ResourceLink href={pagePath('/admin/system/features')}>{chunks}</ResourceLink>
                })}
              />
            </SettingsSection>
          )}
        </SettingsSections>
      </PageContent>
    </StandardPage>
  )
}

export const McpPageSkeleton = () => (
  <McpPageClient
    on
    tokenScopes={[]}
    tokenMaxExpiryDays={30}
    loading
  />
)
