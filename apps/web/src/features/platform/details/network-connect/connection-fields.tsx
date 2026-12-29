'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { TokenInput } from '@/shared/ui/token-input'
import type { AddressChoice, ConnectionDraft } from './network-connect-model'

/** The parts of a connection that Docker chooses by itself when they are left empty, under one line. */
export const ConnectionFields = ({
  draft,
  addresses,
  aliasesInvalid,
  checked,
  onChange,
  onChecked
}: {
  draft: ConnectionDraft
  addresses: AddressChoice[]
  aliasesInvalid: boolean
  /** Whether to say what is wrong with an address: not while a person types the first one. */
  checked: boolean
  onChange: (draft: ConnectionDraft) => void
  onChecked: () => void
}) => {
  const t = useTranslations('platformDetails.networkConnect')
  const [opened, setOpened] = useState(false)
  // A problem is never hidden, also one that comes with a change of the network.
  const hasProblem = aliasesInvalid || (checked && addresses.some(({ problem }) => problem !== null))
  return (
    <Disclosure
      open={opened || hasProblem}
      onToggle={({ currentTarget }) => {
        if (hasProblem && !currentTarget.open) currentTarget.open = true
        else setOpened(currentTarget.open)
      }}
    >
      <DisclosureSummary className='touch-control flex min-h-9 w-fit list-none items-center gap-2 rounded-control text-sm font-medium touch:text-base/6'>
        <DisclosureChevron
          direction='right'
          className='size-4 text-foreground-muted'
        />
        {addresses.length ? t('options') : t('aliases')}
      </DisclosureSummary>
      <div className='grid gap-4 pt-3'>
        {addresses.map(({ field, subnets, problem }) => (
          <FormField
            key={field}
            layout='vertical'
            label={t(field)}
            description={t('addressHint', { subnets: subnets.join(', ') })}
            error={checked && problem ? t(`problems.${problem}`) : undefined}
          >
            <Input
              autoCapitalize='none'
              autoComplete='off'
              autoCorrect='off'
              spellCheck={false}
              maxLength={64}
              value={draft[field]}
              className='font-mono'
              onChange={event => onChange({ ...draft, [field]: event.target.value })}
              onBlur={() => {
                if (draft[field].trim()) onChecked()
              }}
            />
          </FormField>
        ))}
        <FormField
          layout='vertical'
          label={t('aliases')}
          description={t('aliasesHint')}
          error={aliasesInvalid ? t('aliasesInvalid') : undefined}
        >
          <TokenInput
            label={t('aliases')}
            values={draft.aliases}
            onChange={aliases => onChange({ ...draft, aliases })}
          />
        </FormField>
      </div>
    </Disclosure>
  )
}
