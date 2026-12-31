'use client'

import { useState } from 'react'
import {
  remoteDesktopEffects,
  remoteDesktopLimits,
  type RemoteDesktopEffects,
  type RemoteDesktopProtocol
} from '@rebroid/core/contracts/remote-desktop-values'
import { keyboardLayouts } from '@rebroid/core/virtual-machines/limits'
import { useTranslations } from 'next-intl'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { PlainInput } from '@/shared/ui/remote-screen/credential-inputs'
import { signInLabel } from './sign-in-draft'
import { SignInFields } from './sign-in-fields'
import { defaultConnectionOptions, type ConnectionAccessForm } from './use-connection-access'
import type { RemoteDesktopOptions } from '@/shared/contracts/remote-desktops'

const protocolOptions = {
  rdp: ['keyboardLayout', 'effects'],
  vnc: ['viewOnly', 'exclusive'],
  ssh: ['command']
} as const satisfies Record<RemoteDesktopProtocol, readonly (keyof RemoteDesktopOptions)[]>

const exampleCommand = 'tmux new -A -s main'
/** No layout can have this name. */
const computersLayout = 'computer'

const OptionFields = ({
  protocol,
  options,
  onChange,
  disabled
}: {
  protocol: RemoteDesktopProtocol
  options: RemoteDesktopOptions
  onChange: (options: RemoteDesktopOptions) => void
  disabled: boolean
}) => {
  const t = useTranslations('signIns.options')
  const change = (part: Partial<RemoteDesktopOptions>) => onChange({ ...options, ...part })
  if (protocol === 'ssh') {
    return (
      <FormField
        layout='vertical'
        label={t('command')}
        hint={t('commandHint')}
      >
        <PlainInput
          className='font-mono'
          placeholder={exampleCommand}
          maxLength={remoteDesktopLimits.command}
          disabled={disabled}
          value={options.command}
          onChange={event => change({ command: event.target.value })}
        />
      </FormField>
    )
  }
  if (protocol === 'vnc') {
    return (
      <>
        {(['viewOnly', 'exclusive'] as const).map(option => (
          <FormField
            key={option}
            layout='horizontal'
            label={t(option)}
            description={t(`${option}Hint`)}
          >
            <Switch
              disabled={disabled}
              checked={options[option]}
              onCheckedChange={checked => change({ [option]: checked })}
            />
          </FormField>
        ))}
      </>
    )
  }
  return (
    <>
      <FormField
        layout='vertical'
        label={t('keyboardLayout')}
      >
        <Select
          value={options.keyboardLayout ?? computersLayout}
          disabled={disabled}
          onValueChange={value => change({ keyboardLayout: keyboardLayouts.find(layout => layout === value) ?? null })}
        >
          <SelectTrigger className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={computersLayout}>{t('computersLayout')}</SelectItem>
            {keyboardLayouts.map(layout => (
              <SelectItem
                key={layout}
                value={layout}
              >
                {t(`layouts.${layout}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <FormField
        layout='vertical'
        label={t('effects')}
        hint={t('effectsHint')}
      >
        <SegmentedControl<RemoteDesktopEffects>
          aria-label={t('effects')}
          value={options.effects}
          disabled={disabled}
          options={remoteDesktopEffects.map(value => ({ value, label: t(`effectLevels.${value}`) }))}
          onValueChange={effects => change({ effects })}
        />
      </FormField>
    </>
  )
}

/**
 * How the account signs in to a connection, and the settings of its protocol. The settings stay closed unless some were
 * changed. A caller whose form can be sent shows `invalid` only once somebody tried.
 */
export const ConnectionAccessFields = ({
  access: { draft, choices, change },
  invalid,
  protocol,
  connectionName,
  disabled = false
}: {
  access: Pick<ConnectionAccessForm, 'draft' | 'choices' | 'change'>
  invalid: ConnectionAccessForm['invalid']
  protocol: RemoteDesktopProtocol
  connectionName: string
  disabled?: boolean
}) => {
  const t = useTranslations('signIns')
  const { signIn, options } = draft
  const [opened] = useState(() =>
    protocolOptions[protocol].some(name => options[name] !== defaultConnectionOptions[name])
  )
  const isSaved = signIn !== 'ask' && signIn !== 'new'
  /** Over SSH a person looks for the word key or certificate, so each way to sign in is a choice of its own. */
  const newChoices = protocol === 'ssh' ? (['newPassword', 'newKey'] as const) : (['new'] as const)
  const newKey = draft.fresh.method === 'key' ? 'newKey' : 'newPassword'
  const askHint = protocol === 'ssh' ? 'choice.askKeyHint' : 'choice.askHint'
  const choose = (value: string) => {
    if (value !== 'newPassword' && value !== 'newKey') change({ signIn: value })
    else change({ signIn: 'new', fresh: { ...draft.fresh, method: value === 'newKey' ? 'key' : 'password' } })
  }
  return (
    <>
      <FormField
        layout='vertical'
        label={t('choice.label')}
        hint={t(isSaved || signIn === 'new' ? 'choice.savedHint' : askHint)}
      >
        <Select
          value={signIn === 'new' && protocol === 'ssh' ? newKey : signIn}
          disabled={disabled}
          onValueChange={choose}
        >
          <SelectTrigger className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='ask'>{t('choice.ask')}</SelectItem>
            {choices?.map(choice => (
              <SelectItem
                key={choice.id}
                value={choice.id}
              >
                {signInLabel(choice)}
              </SelectItem>
            ))}
            {isSaved && !choices ? <SelectItem value={signIn}>{t('choice.saved')}</SelectItem> : null}
            {newChoices.map(choice => (
              <SelectItem
                key={choice}
                value={choice}
              >
                {t(`choice.${choice}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      {signIn === 'ask' && protocol !== 'vnc' ? (
        <FormField
          layout='vertical'
          label={t('choice.username')}
          hint={t('choice.usernameHint')}
        >
          <PlainInput
            maxLength={remoteDesktopLimits.username}
            disabled={disabled}
            value={draft.username}
            onChange={event => change({ username: event.target.value })}
          />
        </FormField>
      ) : null}
      {signIn === 'new' ? (
        <SignInFields
          draft={draft.fresh}
          onChange={part => change({ fresh: { ...draft.fresh, ...part } })}
          invalid={invalid}
          protocol={protocol}
          fallbackName={connectionName}
          disabled={disabled}
        />
      ) : null}
      <Disclosure open={opened || undefined}>
        <DisclosureSummary className='flex min-h-10 w-fit list-none items-center gap-2 rounded-control text-sm font-medium touch:text-base/6'>
          <DisclosureChevron
            direction='right'
            className='size-4 text-foreground-muted'
          />
          {t('options.title')}
        </DisclosureSummary>
        <div className='grid gap-5 pt-3'>
          <OptionFields
            protocol={protocol}
            options={options}
            onChange={next => change({ options: next })}
            disabled={disabled}
          />
        </div>
      </Disclosure>
    </>
  )
}
