'use client'

import { useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { mcpPath, type ApiTokenScope } from '@/shared/contracts/api-token'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsBlock, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { GenerateTokenDialog } from '../../ui/generate-token-dialog'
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
                <SettingsBlock className='grid gap-3'>
                  <SegmentedControl
                    aria-label={t('setup.tool')}
                    value={tool}
                    options={assistantTools.map(value => ({ value, label: t(`setup.tools.${value}`) }))}
                    onValueChange={setTool}
                  />
                  <div className='flex min-w-0 flex-wrap items-center justify-between gap-2'>
                    <p className='min-w-0 text-sm text-foreground-muted'>{t(`setup.hints.${tool}`)}</p>
                    <CopyButton
                      value={assistantSetup(tool, address, token || tokenPlaceholder)}
                      label={t('setup.copy')}
                      disabled={!origin}
                    />
                  </div>
                  {origin ? (
                    <pre className='m-0 min-w-0 whitespace-pre-wrap rounded-control bg-surface-band p-3 font-mono text-sm [overflow-wrap:anywhere]'>
                      <code>{assistantSetup(tool, address, token ? coveredToken : tokenPlaceholder)}</code>
                    </pre>
                  ) : (
                    <Skeleton className='h-16 w-full' />
                  )}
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
