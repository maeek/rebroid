'use client'

import { useId, useState } from 'react'
import { workspaceTemplateLimits } from '@rebroid/core/contracts/container-workspace-values'
import { IconPlus, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useFieldModified } from '@/components/ui/field-changes'
import { FieldValidation } from '@/components/ui/field-validation'
import { Input } from '@/components/ui/input'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { RowActionButton } from '@/components/ui/row-actions'
import { cn } from '@/lib/utils'
import { isSecretVariable } from '@/shared/model/secret-values'
import { RevealButton, ShowSecretsSwitch } from '@/shared/ui/masked-value/masked-value'
import { SettingsBlock } from '@/shared/ui/settings/settings-layout'
import { variableProblems } from './template-draft'
import type { WorkspaceVariable } from '@/shared/contracts/container-workspaces'

/** An example, the same in every language. */
const exampleVariable = { name: 'LANG', value: 'pl_PL.UTF-8' }

/** Text that a browser should neither complete nor correct. */
const verbatim = { autoCapitalize: 'none', autoComplete: 'off', spellCheck: false } as const

/**
 * Which secrets show: what the switch of the section says, except for those that their own button turned. Variables are
 * known by name, so that a secret stays covered when a row above it goes away.
 */
const useShownSecrets = () => {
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

const VariableRow = ({
  variable,
  number,
  error,
  shown,
  onToggleShown,
  onChange,
  onRemove
}: {
  variable: WorkspaceVariable
  number: number
  error?: string
  /** Whether a value that looks like a secret may show. */
  shown: boolean
  onToggleShown: () => void
  onChange: (variable: WorkspaceVariable) => void
  onRemove: () => void
}) => {
  const t = useTranslations('workspaceTemplates.editor')
  const id = useId()
  const secret = isSecretVariable(variable.name, variable.value)
  return (
    <li className='min-w-0'>
      <div className='flex min-w-0 items-start gap-2'>
        <div className='grid min-w-0 flex-1 gap-2 @min-[34rem]/settings-panel:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'>
          <Input
            {...verbatim}
            className='font-mono aria-invalid:border-danger'
            aria-label={t('variableName', { number })}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? id : undefined}
            placeholder={exampleVariable.name}
            maxLength={workspaceTemplateLimits.variableName}
            value={variable.name}
            onChange={event => onChange({ ...variable, name: event.target.value })}
          />
          <div className='relative min-w-0'>
            <Input
              {...verbatim}
              type={secret && !shown ? 'password' : 'text'}
              // Browsers offer the password of Rebroid itself for `off`.
              autoComplete={secret ? 'new-password' : 'off'}
              className={cn('font-mono', secret && 'pe-11 touch:pe-12')}
              aria-label={t('variableValue', { number })}
              placeholder={exampleVariable.value}
              maxLength={workspaceTemplateLimits.variableValue}
              value={variable.value}
              onChange={event => onChange({ ...variable, value: event.target.value })}
            />
            {secret ? (
              <span className='absolute inset-y-0 end-1.5 flex items-center'>
                <RevealButton
                  label={variable.name || t('variableValue', { number })}
                  revealed={shown}
                  onToggle={onToggleShown}
                />
              </span>
            ) : null}
          </div>
        </div>
        <RowActionButton
          label={t('variableRemove', { number })}
          onClick={onRemove}
        >
          <IconX aria-hidden />
        </RowActionButton>
      </div>
      {error ? (
        <FieldValidation
          id={id}
          error={error}
        />
      ) : null}
    </li>
  )
}

/** The environment variables of a template, a name and a value in each row. */
export const EnvironmentField = ({
  environment,
  error,
  onChange
}: {
  environment: readonly WorkspaceVariable[]
  /** A refusal of the server, which does not say which row it means. */
  error?: string
  onChange: (environment: WorkspaceVariable[]) => void
}) => {
  const t = useTranslations('workspaceTemplates')
  const errorId = useId()
  const modified = useFieldModified('environment')
  const problems = variableProblems(environment)
  const secrets = useShownSecrets()
  return (
    <SettingsBlock className='grid gap-4'>
      <div className='flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2'>
        <div className='grid min-w-0 flex-1 basis-48 gap-1'>
          <h3 className='text-sm leading-5 font-medium touch:text-base/6'>
            <DraftFieldLabel modified={modified}>{t('editor.variables')}</DraftFieldLabel>
          </h3>
          <p className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>
            {t('editor.variablesDescription')}
          </p>
        </div>
        <div className='flex flex-wrap items-center gap-x-4 gap-y-2'>
          {environment.some(({ name, value }) => isSecretVariable(name, value)) ? (
            <ShowSecretsSwitch
              shown={secrets.shown}
              onShownChange={secrets.showAll}
            />
          ) : null}
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={environment.length >= workspaceTemplateLimits.variables}
            onClick={() => onChange([...environment, { name: '', value: '' }])}
          >
            <IconPlus aria-hidden />
            {t('editor.variableAdd')}
          </Button>
        </div>
      </div>
      {environment.length > 0 ? (
        <ul
          aria-label={t('editor.variables')}
          className='grid gap-2'
        >
          {environment.map((variable, index) => {
            const problem = problems[index]
            return (
              <VariableRow
                key={index}
                variable={variable}
                number={index + 1}
                error={problem ? t(`problems.${problem}`) : undefined}
                shown={secrets.isShown(variable.name)}
                onToggleShown={() => secrets.toggle(variable.name)}
                onChange={next => onChange(environment.map((item, at) => (at === index ? next : item)))}
                onRemove={() => onChange(environment.filter((_, at) => at !== index))}
              />
            )
          })}
        </ul>
      ) : null}
      {error && !problems.some(Boolean) ? (
        // No row is marked, so focus goes to the message itself.
        <div
          data-save-failure
          tabIndex={-1}
        >
          <FieldValidation
            id={errorId}
            error={error}
          />
        </div>
      ) : null}
    </SettingsBlock>
  )
}
