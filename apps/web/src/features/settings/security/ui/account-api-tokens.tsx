'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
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
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useFailureText } from '@/hooks/use-failure-text'
import { generateApiTokenAction, revokeApiTokenAction } from '@/server/users/actions/api-token-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { apiTokenExpiryDays, type ApiTokenSummary, type ApiTokenScope } from '@/shared/contracts/api-token'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { SecretReveal } from '@/shared/ui/secret-reveal'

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
          Generate token
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{credential ? 'Copy your API token' : 'Generate API token'}</DialogTitle>
          <DialogDescription>
            {credential
              ? 'Save this token in your integration now. Closing this dialog hides the token permanently.'
              : 'Choose the operations your integration needs.'}
          </DialogDescription>
        </DialogHeader>
        {credential ? (
          <>
            <SecretReveal value={credential} />
            <DialogFooter>
              <CopyButton
                value={credential}
                label='Copy token'
              />
              <Button
                type='button'
                onClick={() => changeOpen(false)}
              >
                Done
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
              label='Name'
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
              <legend className='mb-2 text-sm font-medium touch:text-base/6'>Scopes</legend>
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
                <p className='mt-2 text-sm text-foreground-muted'>
                  Pair with users:write to manage Administrators membership and reset administrator passwords.
                </p>
              )}
            </fieldset>
            <FormField
              label='Expires after'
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
                      {days} days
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
              pendingLabel='Generating…'
              submitLabel='Generate token'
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
    <Section
      title='API tokens'
      surface='plain'
      description={
        <Link
          href='/help/api'
          className='underline'
        >
          API reference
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
        <p className='text-sm text-foreground-muted'>You have no API tokens.</p>
      ) : (
        <ul className='divide-y divide-surface-border'>
          {tokens.map(token => (
            <li
              key={token.id}
              className='flex flex-wrap items-center justify-between gap-3 py-3'
            >
              <div className='grid min-w-0 gap-1'>
                <strong className='break-words'>{token.name}</strong>
                <span className='break-words font-mono text-xs'>{token.scopes.join(', ')}</span>
                <div className='flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-muted'>
                  <span>
                    Created{' '}
                    <DateTimeValue
                      compact
                      value={new Date(token.createdAt).toISOString()}
                    />
                  </span>
                  <span>
                    Expires{' '}
                    <DateTimeValue
                      compact
                      value={new Date(token.expiresAt).toISOString()}
                    />
                  </span>
                  <span>
                    Last used{' '}
                    {token.lastUsedAt ? (
                      <DateTimeValue
                        compact
                        value={new Date(token.lastUsedAt).toISOString()}
                      />
                    ) : (
                      'never'
                    )}
                  </span>
                </div>
              </div>
              <Button
                type='button'
                variant='danger-ghost'
                aria-label={`Revoke ${token.name}`}
                onClick={() => {
                  setSelected(token)
                  setError('')
                }}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmMutationDialog
        open={selected !== null}
        title={`Revoke ${selected?.name ?? 'token'}?`}
        description='This integration will lose API access immediately.'
        confirmLabel='Revoke token'
        pendingLabel='Revoking…'
        pending={pending}
        error={error}
        onConfirm={() => void revoke()}
        onOpenChange={open => {
          if (!open) setSelected(null)
        }}
      />
    </Section>
  )
}
