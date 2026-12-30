'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import type { EgressGateway } from '@/shared/contracts/egress-gateways'

/** The Keep attached setting, shared by the attach confirmation and the edit form. */
export const KeepAttachedField = ({
  gateway,
  checked,
  disabled,
  note,
  onCheckedChange
}: {
  gateway: EgressGateway
  checked: boolean
  disabled: boolean
  /** Said after the description, such as when the setting is saved. */
  note?: ReactNode
  onCheckedChange: (checked: boolean) => void
}) => {
  const t = useTranslations('platformEgressGateways.keepAttached')
  return (
    <div className='grid gap-0.5 text-sm'>
      <label
        htmlFor={`keep-attached-box-${gateway.id}`}
        className='flex w-fit cursor-pointer items-center gap-3 font-medium'
      >
        <Checkbox
          id={`keep-attached-box-${gateway.id}`}
          checked={checked}
          disabled={disabled}
          aria-describedby={`keep-attached-${gateway.id}`}
          onCheckedChange={next => onCheckedChange(next === true)}
        />
        {t('label')}
      </label>
      <p
        id={`keep-attached-${gateway.id}`}
        className='ps-7 text-foreground-muted'
      >
        {t.rich('description', {
          container: gateway.containerName,
          code: chunks => <code className='font-mono text-xs'>{chunks}</code>
        })}
        <span aria-live='polite'>{note ? <> {note}</> : null}</span>
      </p>
    </div>
  )
}
