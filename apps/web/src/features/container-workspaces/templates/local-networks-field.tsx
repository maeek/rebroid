'use client'

import { useRef, useState } from 'react'
import { workspaceTemplateLimits } from '@rebroid/core/contracts/container-workspace-values'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useFieldModified } from '@/components/ui/field-changes'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { IpRangeAddField, IpRangeList, IpRangeListItem } from '@/shared/ui/network/ip-range-list'
import { SettingsBlock } from '@/shared/ui/settings/settings-layout'
import { addLocalNetworks, type NetworkEntryProblem, type TemplateDraft } from './template-draft'

const shortLabel = (entry: string) => (entry.length > 40 ? `${entry.slice(0, 40)}…` : entry)

/** The local addresses containers may reach, one row each. */
export const LocalNetworksField = ({
  networks,
  entry,
  error,
  onChange
}: {
  networks: readonly string[]
  /** What is typed and not added yet. */
  entry: string
  error?: string
  onChange: (patch: Partial<Pick<TemplateDraft, 'localNetworks' | 'localEntry'>>) => void
}) => {
  const t = useTranslations('workspaceTemplates.editor')
  const tNetworks = useTranslations('workspaceTemplates.networks')
  const modified = useFieldModified('localNetworks')
  const input = useRef<HTMLInputElement>(null)
  const [refusal, setRefusal] = useState<{ text: string; problem: NetworkEntryProblem } | null>(null)
  // Discarding the changes takes the refused text away, and the refusal with it.
  const problem = refusal?.text === entry ? refusal.problem : null

  const add = () => {
    const result = addLocalNetworks(networks, entry)
    if ('problem' in result) {
      setRefusal({ text: entry, problem: result.problem })
      return
    }
    onChange({ localNetworks: result.networks, localEntry: '' })
    setRefusal(null)
  }

  return (
    <SettingsBlock className='grid gap-4'>
      <h3 className='text-sm leading-5 font-medium touch:text-base/6'>
        <DraftFieldLabel modified={modified}>{t('local')}</DraftFieldLabel>
      </h3>
      <IpRangeAddField
        label={t('localAdd')}
        placeholder='192.168.1.0/24'
        description={t('localDescription')}
        inputRef={input}
        value={entry}
        error={
          problem
            ? tNetworks(problem.code, {
                entry: shortLabel(problem.entry),
                max: workspaceTemplateLimits.localNetworks
              })
            : error
        }
        onValueChange={value => {
          onChange({ localEntry: value })
          setRefusal(null)
        }}
        onAdd={add}
        action={
          <Button
            type='button'
            variant='outline'
            onClick={add}
          >
            <IconPlus aria-hidden />
            {t('add')}
          </Button>
        }
      />
      {networks.length > 0 ? (
        <IpRangeList label={t('local')}>
          {networks.map(cidr => (
            <IpRangeListItem
              key={cidr}
              cidr={cidr}
              onRemove={() => {
                onChange({ localNetworks: networks.filter(item => item !== cidr) })
                // The row and its button go away, so keep keyboard focus in the editor.
                input.current?.focus()
              }}
            />
          ))}
        </IpRangeList>
      ) : null}
    </SettingsBlock>
  )
}
