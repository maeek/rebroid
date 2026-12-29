'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useAction } from '@/hooks/use-action'
import { revokeApiTokenAction } from '@/server/users/actions/api-token-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { apiTokenExpiryDays, type ApiTokenSummary, type ApiTokenScope } from '@/shared/contracts/api-token'
import { pagePath } from '@/shared/navigation/path'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { SettingsBlock, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { ApiTokenAccessSummary } from './api-token-access'
import { GenerateTokenDialog } from './generate-token-dialog'

const TokenTime = ({ value }: { value: number }) => (
  <DateTimeValue
    compact
    value={new Date(value).toISOString()}
  />
)

export function AccountApiTokens({
  tokens,
  scopes,
  maxExpiryDays = apiTokenExpiryDays.at(-1) ?? 365
}: {
  tokens: ApiTokenSummary[]
  scopes: ApiTokenScope[]
  maxExpiryDays?: number
}) {
  const t = useTranslations('settingsSecurity.apiTokens')
  const router = useRouter()
  const [selected, setSelected] = useState<ApiTokenSummary | null>(null)
  const { run, pending, failure, clearFailure } = useAction()
  if (!tokens.length && !scopes.length) return null
  async function revoke() {
    if (!selected) return
    await run(async () => {
      unwrapActionResult(await revokeApiTokenAction(selected.id))
      setSelected(null)
      router.refresh()
    })
  }
  return (
    <SettingsSection
      title={t('title')}
      description={
        <Link
          href={pagePath('/help/api')}
          className='underline'
        >
          {t('reference')}
        </Link>
      }
      actions={
        scopes.length > 0 && (
          <GenerateTokenDialog
            scopes={scopes}
            maxExpiryDays={maxExpiryDays}
            onGenerated={() => router.refresh()}
          />
        )
      }
    >
      {tokens.length === 0 ? (
        <SettingsBlock>
          <p className='text-sm text-foreground-muted'>{t('empty')}</p>
        </SettingsBlock>
      ) : (
        tokens.map(token => (
          <SettingsItem
            key={token.id}
            title={<span className='break-words'>{token.name}</span>}
            description={
              <div className='grid gap-1'>
                <ApiTokenAccessSummary scopes={token.scopes} />
                <span className='flex flex-wrap gap-x-4 gap-y-1'>
                  <span>{t.rich('created', { time: () => <TokenTime value={token.createdAt} /> })}</span>
                  <span>{t.rich('expires', { time: () => <TokenTime value={token.expiresAt} /> })}</span>
                  <span>
                    {token.lastUsedAt === null
                      ? t('neverUsed')
                      : t.rich('lastUsed', { time: () => <TokenTime value={token.lastUsedAt ?? 0} /> })}
                  </span>
                </span>
              </div>
            }
          >
            <Button
              type='button'
              variant='danger-ghost'
              aria-label={t('revokeLabel', { name: token.name })}
              onClick={() => {
                setSelected(token)
                clearFailure()
              }}
            >
              {t('revoke')}
            </Button>
          </SettingsItem>
        ))
      )}
      <ConfirmMutationDialog
        open={selected !== null}
        title={selected ? t('revokeTitle', { name: selected.name }) : t('revokeTokenTitle')}
        description={t('revokeDescription')}
        confirmLabel={t('revokeConfirm')}
        pendingLabel={t('revoking')}
        pending={pending}
        error={failure?.message}
        onConfirm={() => void revoke()}
        onOpenChange={open => {
          if (!open) setSelected(null)
        }}
      />
    </SettingsSection>
  )
}
