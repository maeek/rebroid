'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DialogFooter } from '@/components/ui/dialog'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAction } from '@/hooks/use-action'
import { generateApiTokenAction } from '@/server/users/actions/api-token-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { apiTokenExpiryDays, type ApiTokenScope } from '@/shared/contracts/api-token'
import { scopesOfAccess } from '@/shared/model/settings/token-access'
import { SecretReveal } from '@/shared/ui/secret-reveal'
import { accessOfPreset, ApiTokenAccessFields, offeredGroups, type TokenPresetChoice } from './api-token-access'

const tokenExpiryChoices = (maxExpiryDays: number) => apiTokenExpiryDays.filter(days => days <= maxExpiryDays)

/** 30 days when the policy allows it, otherwise the longest lifetime it allows. */
const defaultTokenExpiry = (choices: readonly number[]) => String(choices.includes(30) ? 30 : (choices.at(-1) ?? 7))

function GenerateTokenForm({
  scopes: offered,
  maxExpiryDays,
  firstPreset,
  onGenerated
}: {
  scopes: ApiTokenScope[]
  maxExpiryDays: number
  firstPreset: TokenPresetChoice
  onGenerated: (credential: string) => void
}) {
  const t = useTranslations('settingsSecurity.apiTokens.generate')
  const expiryChoices = tokenExpiryChoices(maxExpiryDays)
  const [name, setName] = useState('')
  const [preset, setPreset] = useState(firstPreset)
  const [access, setAccess] = useState(() => accessOfPreset(firstPreset))
  const scopes = scopesOfAccess(access)
  const [expiry, setExpiry] = useState(() => defaultTokenExpiry(expiryChoices))
  const { run, pending, failure } = useAction()
  const generate = () =>
    run(async () => {
      const result = unwrapActionResult(
        await generateApiTokenAction({
          name,
          scopes,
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
      submitDisabled={!name.trim() || !scopes.length}
      pending={pending}
      failure={failure}
      onSubmit={() => void generate()}
    >
      <div className='grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]'>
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
      </div>
      <fieldset
        disabled={pending}
        className='min-w-0'
      >
        <legend className='sr-only'>{t('access')}</legend>
        <ApiTokenAccessFields
          preset={preset}
          access={access}
          offered={offered}
          onChange={(nextPreset, nextAccess) => {
            setPreset(nextPreset)
            setAccess(nextAccess)
          }}
        />
      </fieldset>
    </DialogForm>
  )
}

/** The button that makes an API token, with its dialog. */
export function GenerateTokenDialog({
  scopes,
  maxExpiryDays,
  firstPreset = 'custom',
  showsCredential = true,
  onGenerated
}: {
  scopes: ApiTokenScope[]
  maxExpiryDays: number
  /** What the form starts with. */
  firstPreset?: TokenPresetChoice
  /** Off for a page that shows the new token itself: the dialog then closes. */
  showsCredential?: boolean
  onGenerated: (credential: string) => void
}) {
  const t = useTranslations('settingsSecurity.apiTokens.generate')
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [credential, setCredential] = useState('')
  // A column for each group of areas. Only administrators have the third.
  const formSize = offeredGroups(scopes).length > 2 ? '7xl' : '5xl'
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
        description={credential ? t('credentialDescription') : undefined}
        size={credential ? 'xl' : formSize}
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
            firstPreset={firstPreset}
            onGenerated={next => {
              if (showsCredential) setCredential(next)
              else setOpen(false)
              onGenerated(next)
            }}
          />
        )}
      </FormDialog>
    </>
  )
}
