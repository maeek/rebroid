'use client'

import { useId, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { CopyButton } from '@/components/ui/copy-button'
import { DialogFooter } from '@/components/ui/dialog'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAction } from '@/hooks/use-action'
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

function GenerateTokenForm({
  scopes,
  maxExpiryDays,
  onGenerated
}: {
  scopes: ApiTokenScope[]
  maxExpiryDays: number
  onGenerated: (credential: string) => void
}) {
  const t = useTranslations('settingsSecurity.apiTokens.generate')
  const expiryChoices = tokenExpiryChoices(maxExpiryDays)
  const [name, setName] = useState('')
  const scopeId = useId()
  const [selected, setSelected] = useState<ApiTokenScope[]>([])
  const [expiry, setExpiry] = useState(() => defaultTokenExpiry(expiryChoices))
  const { run, pending, failure } = useAction()
  const generate = () =>
    run(async () => {
      const result = unwrapActionResult(
        await generateApiTokenAction({
          name,
          scopes: scopes.filter(scope => selected.includes(scope)),
          expiryDays: Number(expiry)
        })
      )
      onGenerated(result.credential)
    })
  return (
    <DialogForm
      browserValidation
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      submitDisabled={!name.trim() || !selected.length}
      pending={pending}
      failure={failure}
      onSubmit={() => void generate()}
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
                  setSelected(current => (checked ? [...current, scope] : current.filter(value => value !== scope)))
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
        {selected.includes('container-workspaces:use') && (
          <p className='mt-2 text-sm text-foreground-muted'>{t('containerWorkspacesHint')}</p>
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
    </DialogForm>
  )
}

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
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [credential, setCredential] = useState('')
  return (
    <>
      <Button
        ref={trigger}
        type='button'
        variant='secondary'
        aria-haspopup='dialog'
        onClick={() => {
          // The dialog may still be closing, with the last credential in it.
          setCredential('')
          setOpen(true)
        }}
      >
        {t('trigger')}
      </Button>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        onClosed={() => setCredential('')}
        title={credential ? t('credentialTitle') : t('title')}
        description={credential ? t('credentialDescription') : t('description')}
        finalFocus={trigger}
      >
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
                onClick={() => setOpen(false)}
              >
                {t('done')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <GenerateTokenForm
            scopes={scopes}
            maxExpiryDays={maxExpiryDays}
            onGenerated={next => {
              setCredential(next)
              onGenerated()
            }}
          />
        )}
      </FormDialog>
    </>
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
