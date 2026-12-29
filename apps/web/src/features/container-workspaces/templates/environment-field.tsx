'use client'

import { useId } from 'react'
import { workspaceTemplateLimits } from '@rebroid/core/contracts/container-workspace-values'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useFieldModified } from '@/components/ui/field-changes'
import { FieldValidation } from '@/components/ui/field-validation'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { isSecretVariable } from '@/shared/model/secret-values'
import { ShowSecretsSwitch } from '@/shared/ui/masked-value/masked-value'
import { SettingsBlock } from '@/shared/ui/settings/settings-layout'
import { useShownSecrets, VariableRow } from '@/shared/ui/variables/variable-row'
import { variableProblems } from './template-draft'
import type { WorkspaceVariable } from '@/shared/contracts/container-workspaces'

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
          className='grid gap-5 @min-[34rem]/settings-panel:gap-2'
        >
          {environment.map((variable, index) => {
            const problem = problems[index]
            return (
              <VariableRow
                key={index}
                variable={variable}
                number={index + 1}
                limits={{ name: workspaceTemplateLimits.variableName, value: workspaceTemplateLimits.variableValue }}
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
