'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { CopyButton } from '@/components/ui/copy-button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useFailureText } from '@/hooks/use-failure-text'
import { generateApiTokenAction, revokeApiTokenAction } from '@/server/users/actions/api-token-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { apiTokenExpiryDays, type ApiTokenSummary, type ApiTokenScope } from '@/shared/contracts/api-token'
import { pagePath } from '@/shared/navigation/path'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { SecretReveal } from '@/shared/ui/secret-reveal'
import { SettingsBlock, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'

const TokenTime = ({ value }: { value: number }) => (
  <DateTimeValue
    compact
    value={new Date(value).toISOString()}
  />
)

const tokenExpiryChoices = (maxExpiryDays: number) => apiTokenExpiryDays.filter(days => days <= maxExpiryDays)

/** 30 days when the policy allows it, otherwise the longest lifetime it allows. */
const defaultTokenExpiry = (choices: readonly number[]) => String(choices.includes(30) ? 30 : (choices.at(-1) ?? 7))

function GenerateTokenDialog({
  scopes,
  maxExpiryDays,
  onGenerated
}: {
  scopes: ApiTokenScope[]
  maxExpiryDays: number
  onGenerated: () => void
}) {
  const t = useTranslations('settingsSecurity.apiTokens.generate')
  const failureText = useFailureText()
  const expiryChoices = tokenExpiryChoices(maxExpiryDays)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const scopeId = useId()
  const [selected, setSelected] = useState<ApiTokenScope[]>([])
  const [expiry, setExpiry] = useState(() => defaultTokenExpiry(expiryChoices))
  const [credential, setCredential] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  function changeOpen(next: boolean) {
    if (pending) return
    if (!next) {
      setCredential('')
      setName('')
      setExpiry(defaultTokenExpiry(expiryChoices))
      setSelected([])
      setError('')
    }
    setOpen(next)
  }
  async function generate() {
    setPending(true)
    setError('')
    try {
      const result = unwrapActionResult(
        await generateApiTokenAction({
          name,
          scopes: scopes.filter(scope => selected.includes(scope)),
          expiryDays: Number(expiry)
        })
      )
      setCredential(result.credential)
      onGenerated()
    } catch (failure) {
      setError(failureText.message(failure))
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={changeOpen}
    >
      <DialogTrigger asChild>
        <Button
          type='button'
          variant='secondary'
        >
          {t('trigger')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{credential ? t('credentialTitle') : t('title')}</DialogTitle>
          <DialogDescription>{credential ? t('credentialDescription') : t('description')}</DialogDescription>
        </DialogHeader>
        {credential ? (
          <>
            <SecretReveal value={credential} />
            <DialogFooter>
              <CopyButton
                value={credential}
                label={t('copy')}
              />
              <Button
                type='button'
                onClick={() => changeOpen(false)}
              >
                {t('done')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className='grid gap-4'
            onSubmit={event => {
              event.preventDefault()
              void generate()
            }}
          >
            <FormField
              label={t('name')}
              layout='vertical'
            >
              <Input
                name='name'
                maxLength={100}
                required
                autoComplete='off'
                value={name}
                onChange={event => setName(event.target.value)}
              />
            </FormField>
            <fieldset className='min-w-0'>
              <legend className='mb-2 text-sm font-medium touch:text-base/6'>{t('scopes')}</legend>
              <div className='scrollbar-thin grid max-h-56 grid-cols-1 xs:grid-cols-2 gap-x-2 overflow-y-auto overscroll-contain rounded-control border border-surface-border p-1'>
                {scopes.map(scope => (
                  <label
                    key={scope}
                    htmlFor={`${scopeId}-${scope}`}
                    className='flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-2 text-sm hover:bg-control-hover'
                  >
                    <Checkbox
                      id={`${scopeId}-${scope}`}
                      name='scopes'
                      value={scope}
                      checked={selected.includes(scope)}
                      disabled={pending}
                      onCheckedChange={checked =>
                        setSelected(current =>
                          checked ? [...current, scope] : current.filter(value => value !== scope)
                        )
                      }
                    />
                    {scope}
                  </label>
                ))}
              </div>
              {selected.includes('users:manage-admins') && (
                <p className='mt-2 text-sm text-foreground-muted'>{t('manageAdminsHint')}</p>
              )}
              {selected.includes('virtual-machines:use') && (
                <p className='mt-2 text-sm text-foreground-muted'>{t('virtualMachinesHint')}</p>
              )}
            </fieldset>
            <FormField
              label={t('expiry')}
              layout='vertical'
            >
              <Select
                name='expiry'
                value={expiry}
                onValueChange={setExpiry}
              >
                <SelectTrigger className='w-full'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {expiryChoices.map(days => (
                    <SelectItem
                      key={days}
                      value={String(days)}
                    >
                      {t('expiryDays', { days })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            {error && (
              <Notice
                tone='danger'
                title={error}
              />
            )}
            <DialogActions
              onCancel={() => changeOpen(false)}
              disabled={!name.trim() || !selected.length}
              pending={pending}
              pendingLabel={t('pending')}
              submitLabel={t('submit')}
            />
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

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
  const failureText = useFailureText()
  const router = useRouter()
  const [selected, setSelected] = useState<ApiTokenSummary | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  if (!tokens.length && !scopes.length) return null
  async function revoke() {
    if (!selected || pending) return
    setPending(true)
    setError('')
    try {
      unwrapActionResult(await revokeApiTokenAction(selected.id))
      setSelected(null)
      router.refresh()
    } catch (failure) {
      setError(failureText.message(failure))
    } finally {
      setPending(false)
    }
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
              <span className='grid gap-1'>
                <span className='font-mono break-words text-foreground'>{token.scopes.join(', ')}</span>
                <span className='flex flex-wrap gap-x-4 gap-y-1'>
                  <span>{t.rich('created', { time: () => <TokenTime value={token.createdAt} /> })}</span>
                  <span>{t.rich('expires', { time: () => <TokenTime value={token.expiresAt} /> })}</span>
                  <span>
                    {token.lastUsedAt === null
                      ? t('neverUsed')
                      : t.rich('lastUsed', { time: () => <TokenTime value={token.lastUsedAt ?? 0} /> })}
                  </span>
                </span>
              </span>
            }
          >
            <Button
              type='button'
              variant='danger-ghost'
              aria-label={t('revokeLabel', { name: token.name })}
              onClick={() => {
                setSelected(token)
                setError('')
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
        error={error}
        onConfirm={() => void revoke()}
        onOpenChange={open => {
          if (!open) setSelected(null)
        }}
      />
    </SettingsSection>
  )
}
