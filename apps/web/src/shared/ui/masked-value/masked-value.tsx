'use client'

import { useState } from 'react'
import { IconEye, IconEyeOff } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { RowActionButton } from '@/components/ui/row-actions'
import { Switch } from '@/components/ui/switch'
import { isSecretVariable, maskSecrets, secretMask, withheldValue } from '@/shared/model/secret-values'
import type { DetailField } from '@/shared/ui/detail-fields'

/** Whether one covered value shows: as its section says, until the value's own button says otherwise. */
export const useRevealed = (shown: boolean) => {
  const [state, setState] = useState({ shown, revealed: shown })
  // The section's switch has the last word: turning it covers or uncovers every value again.
  const current = state.shown === shown ? state : { shown, revealed: shown }
  if (current !== state) setState(current)
  return [current.revealed, () => setState({ shown, revealed: !current.revealed })] as const
}

export const RevealButton = ({
  label,
  revealed,
  onToggle
}: {
  label: string
  revealed: boolean
  onToggle: () => void
}) => {
  const t = useTranslations('sharedUi.maskedValue')
  const Icon = revealed ? IconEyeOff : IconEye
  return (
    <RowActionButton
      label={revealed ? t('hide', { label }) : t('show', { label })}
      className='size-6 text-foreground-muted [&_svg]:size-3.5'
      onClick={onToggle}
    >
      <Icon aria-hidden />
    </RowActionButton>
  )
}

/**
 * A value that stays covered until someone asks for it, so that it is not read over a shoulder or from a screenshot.
 * The value is in the document only while it shows. It is not protection: the page has the value already.
 */
export const MaskedValue = ({
  label,
  value,
  shown = false,
  partly = false
}: {
  /** What the value belongs to, for the name of the button. */
  label: string
  value: string
  /** What the switch of the section says. */
  shown?: boolean
  /** Covers only the secrets within a longer text. */
  partly?: boolean
}) => {
  const t = useTranslations('sharedUi.maskedValue')
  const [revealed, toggle] = useRevealed(shown)
  return (
    <>
      {revealed ? value : null}
      {!revealed && partly ? maskSecrets(value) : null}
      {!revealed && !partly ? (
        <>
          <span aria-hidden>{secretMask}</span>
          <span className='sr-only'>{t('covered')}</span>
        </>
      ) : null}
      <span className='ms-1 inline-flex align-middle'>
        <RevealButton
          label={label}
          revealed={revealed}
          onToggle={toggle}
        />
      </span>
    </>
  )
}

/** In place of a value that Rebroid does not hand out. */
export const WithheldValue = () => {
  const t = useTranslations('sharedUi.maskedValue')
  return <span className='font-sans text-foreground-muted'>{t('withheld')}</span>
}

/** Uncovers all secrets of a section. Show it only where the section has some. */
export const ShowSecretsSwitch = ({
  shown,
  onShownChange
}: {
  shown: boolean
  onShownChange: (shown: boolean) => void
}) => {
  const t = useTranslations('sharedUi.maskedValue')
  return (
    <label className='touch-control inline-flex cursor-pointer items-center gap-2 text-sm text-foreground-muted'>
      {t('showSecrets')}
      <Switch
        aria-label={t('showSecrets')}
        checked={shown}
        onCheckedChange={onShownChange}
      />
    </label>
  )
}

/** A named value, such as an environment variable, a label or an option, as a detail field that covers a secret. */
export const variableField = ({
  name,
  value,
  shown,
  empty
}: {
  name: string
  value: string
  /** What the switch of the section says. */
  shown: boolean
  /** Shown for a variable without a value. */
  empty: string
}): DetailField => {
  if (!value) return { label: name, value: empty }
  if (value === withheldValue) return { label: name, value: <WithheldValue /> }
  const secret = isSecretVariable(name, value)
  return {
    label: name,
    value: secret ? (
      <MaskedValue
        label={name}
        value={value}
        shown={shown}
      />
    ) : (
      value
    ),
    copyValue: value,
    code: true,
    fullWidth: !secret && value.length > 40
  }
}
