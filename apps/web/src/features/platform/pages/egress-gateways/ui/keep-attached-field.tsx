'use client'

import type { ReactNode } from 'react'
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
}) => (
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
      Keep attached
    </label>
    <p
      id={`keep-attached-${gateway.id}`}
      className='ps-7 text-foreground-muted'
    >
      When {gateway.containerName} is recreated or restarted without the network, for example by{' '}
      <code className='font-mono text-xs'>docker compose up</code>, Rebroid attaches it again. If that needs a restart,
      Rebroid restarts {gateway.containerName} and the containers that share its network.
      {note ? <> {note}</> : null}
    </p>
  </div>
)
