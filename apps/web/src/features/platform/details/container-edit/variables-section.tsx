'use client'

import { useState } from 'react'
import { maxEnvironmentValueLength } from '@rebroid/core/contracts/docker-values'
import { IconPlus, IconRestore } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { RowActionButton } from '@/components/ui/row-actions'
import { isSecretVariable } from '@/shared/model/secret-values'
import { ShowSecretsSwitch } from '@/shared/ui/masked-value/masked-value'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { useShownSecrets, VariableRow } from '@/shared/ui/variables/variable-row'
import { newVariable, type VariableDraft } from './container-draft'
import { patchRow, withoutRow, type ContainerForm } from './container-form'
import { useProblemText } from './use-setting-names'

/** Whether the container had only what its image sets. Such a row keeps its place while it is edited. */
const wasOfImage = ({ saved }: VariableDraft) => saved !== null && saved.imageValue === saved.value

const variableLimits = { name: 255, value: maxEnvironmentValueLength }

export const VariablesSection = ({ form }: { form: ContainerForm }) => {
  const t = useTranslations('platformContainerEdit')
  const problemText = useProblemText()
  const secrets = useShownSecrets()
  const [imageOpen, setImageOpen] = useState(false)
  const { draft, problems, update, nextId } = form
  const own = draft.env.filter(row => !wasOfImage(row))
  const ofImage = draft.env.filter(wasOfImage)

  const rowOf = (row: VariableDraft, index: number) => {
    const { id, name, value, saved } = row
    const problem = problems[`${id}.name`]
    const imageValue = saved?.imageValue ?? null
    const replaced = imageValue !== null && value !== imageValue
    return (
      <VariableRow
        key={id}
        variable={row}
        number={index + 1}
        limits={variableLimits}
        nameFixed={imageValue !== null}
        note={replaced ? t('variables.replaced') : undefined}
        error={problemText(problem)}
        shown={secrets.isShown(name)}
        action={
          replaced ? (
            <RowActionButton
              label={t('variables.restore', { name })}
              onClick={() => update({ env: patchRow(draft.env, id, { value: imageValue }) })}
            >
              <IconRestore aria-hidden />
            </RowActionButton>
          ) : undefined
        }
        onToggleShown={() => secrets.toggle(name)}
        onChange={variable => update({ env: patchRow(draft.env, id, variable) })}
        onRemove={imageValue === null ? () => update({ env: withoutRow(draft.env, id) }) : undefined}
      />
    )
  }

  return (
    <SettingsSection
      title={t('variables.title')}
      actions={
        <div className='flex flex-wrap items-center gap-x-4 gap-y-2'>
          {draft.env.some(({ name, value }) => isSecretVariable(name, value)) ? (
            <ShowSecretsSwitch
              shown={secrets.shown}
              onShownChange={secrets.showAll}
            />
          ) : null}
          <Button
            type='button'
            variant='secondary'
            size='sm'
            onClick={() => update({ env: [...draft.env, newVariable(nextId())] })}
          >
            <IconPlus aria-hidden />
            {t('variables.add')}
          </Button>
        </div>
      }
    >
      <SettingsBlock>
        {own.length > 0 ? (
          <ul
            aria-label={t('variables.title')}
            className='grid gap-5 @min-[34rem]/settings-panel:gap-2'
          >
            {own.map(rowOf)}
          </ul>
        ) : (
          <p className='text-sm text-foreground-muted'>{t('variables.none')}</p>
        )}
      </SettingsBlock>
      {ofImage.length > 0 ? (
        <SettingsBlock className='py-2'>
          <Disclosure
            open={imageOpen}
            onToggle={event => setImageOpen(event.currentTarget.open)}
          >
            <DisclosureSummary className='touch-control flex min-h-9 w-fit list-none items-center gap-2 rounded-control text-sm text-foreground-muted touch:text-base/6'>
              <DisclosureChevron
                direction='right'
                className='size-4'
              />
              {t('variables.ofImage', { count: ofImage.length })}
            </DisclosureSummary>
            <ul
              aria-label={t('variables.ofImage', { count: ofImage.length })}
              className='grid gap-5 py-2 @min-[34rem]/settings-panel:gap-2'
            >
              {ofImage.map(rowOf)}
            </ul>
          </Disclosure>
        </SettingsBlock>
      ) : null}
    </SettingsSection>
  )
}
