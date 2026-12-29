'use client'

import { useId, useState, type ReactNode } from 'react'
import { IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { FieldValidation } from '@/components/ui/field-validation'
import { Input } from '@/components/ui/input'
import { RowActionButton } from '@/components/ui/row-actions'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { isSecretVariable } from '@/shared/model/secret-values'
import { RevealButton } from '@/shared/ui/masked-value/masked-value'

/** An example, the same in every language. */
const exampleVariable = { name: 'LANG', value: 'pl_PL.UTF-8' }

/** Text that a browser should neither complete nor correct. */
const verbatim = { autoCapitalize: 'none', autoComplete: 'off', spellCheck: false } as const

/**
 * Which secrets show: what the switch of the section says, except for those that their own button turned. Variables are
 * known by name, so that a secret stays covered when a row above it goes away.
 */
export const useShownSecrets = () => {
  const [{ shown, turned }, setState] = useState<{ shown: boolean; turned: readonly string[] }>({
    shown: false,
    turned: []
  })
  return {
    shown,
    isShown: (name: string) => shown !== turned.includes(name),
    showAll: (next: boolean) => setState({ shown: next, turned: [] }),
    toggle: (name: string) =>
      setState({
        shown,
        turned: turned.includes(name) ? turned.filter(other => other !== name) : [...turned, name]
      })
  }
}

type Variable = { name: string; value: string }

const VariableValue = ({
  name,
  value,
  label,
  maxLength,
  shown,
  onToggleShown,
  onChange
}: Variable & {
  label: string
  maxLength: number
  shown: boolean
  onToggleShown: () => void
  onChange: (value: string) => void
}) => {
  const secret = isSecretVariable(name, value)
  const covered = secret && !shown
  // A field of one line would drop the line breaks with the first change.
  const manyLines = value.includes('\n')
  return (
    <div className='relative min-w-0'>
      {manyLines && !covered ? (
        <Textarea
          {...verbatim}
          rows={3}
          className={cn('min-h-20 rounded-control font-mono', secret && 'pe-11 touch:pe-12')}
          aria-label={label}
          maxLength={maxLength}
          value={value}
          onChange={event => onChange(event.target.value)}
        />
      ) : (
        <Input
          {...verbatim}
          type={covered ? 'password' : 'text'}
          // Browsers offer the password of Rebroid itself for `off`.
          autoComplete={secret ? 'new-password' : 'off'}
          className={cn('font-mono', secret && 'pe-11 touch:pe-12')}
          aria-label={label}
          placeholder={exampleVariable.value}
          maxLength={maxLength}
          readOnly={manyLines}
          value={value}
          onChange={event => onChange(event.target.value)}
        />
      )}
      {secret ? (
        <span className='absolute top-0 end-1.5 flex h-9 items-center touch:h-(--touch-target-size)'>
          <RevealButton
            label={name || label}
            revealed={shown}
            onToggle={onToggleShown}
          />
        </span>
      ) : null}
    </div>
  )
}

/** An environment variable in a list of a form, inside a settings panel. A value that looks like a secret is covered. */
export const VariableRow = ({
  variable,
  number,
  limits,
  nameFixed = false,
  note,
  error,
  shown,
  action,
  onToggleShown,
  onChange,
  onRemove
}: {
  variable: Variable
  number: number
  /** How long the two may be. */
  limits: { name: number; value: number }
  /** The name cannot be changed, such as one that an image sets. */
  nameFixed?: boolean
  /** Under the fields, such as what the image sets. */
  note?: ReactNode
  error?: string
  /** Whether a value that looks like a secret may show. */
  shown: boolean
  /** In place of Remove. */
  action?: ReactNode
  onToggleShown: () => void
  onChange: (variable: Variable) => void
  onRemove?: () => void
}) => {
  const t = useTranslations('sharedUi.variables')
  const id = useId()
  const { name, value } = variable
  return (
    <li className='min-w-0'>
      <div className='flex min-w-0 items-start gap-2'>
        <div className='grid min-w-0 flex-1 gap-2 @min-[34rem]/settings-panel:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'>
          {nameFixed ? (
            <span className='min-w-0 self-center px-0.5 font-mono text-sm [overflow-wrap:anywhere]'>{name}</span>
          ) : (
            <Input
              {...verbatim}
              className='font-mono aria-invalid:border-danger'
              aria-label={t('name', { number })}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? id : undefined}
              placeholder={exampleVariable.name}
              maxLength={limits.name}
              value={name}
              onChange={event => onChange({ ...variable, name: event.target.value })}
            />
          )}
          <VariableValue
            name={name}
            value={value}
            label={nameFixed ? t('valueOf', { name }) : t('value', { number })}
            maxLength={limits.value}
            shown={shown}
            onToggleShown={onToggleShown}
            onChange={next => onChange({ ...variable, value: next })}
          />
        </div>
        {action}
        {onRemove ? (
          <RowActionButton
            label={t('remove', { number })}
            onClick={onRemove}
          >
            <IconTrash aria-hidden />
          </RowActionButton>
        ) : null}
      </div>
      {note ? <p className='mt-1 text-xs text-foreground-muted'>{note}</p> : null}
      {error ? (
        <FieldValidation
          id={id}
          error={error}
        />
      ) : null}
    </li>
  )
}
