'use client'

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { egressGatewayStatePresentation } from '@/shared/model/network/egress-gateway-state'
import { directRouteLabel, egressGatewayOptionLabel } from '@/shared/model/network/egress-route'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'

// Gateway ids never contain a colon, so this cannot name a gateway.
const directValue = ':direct'

/**
 * Chooses a gateway, each shown with its state so nobody picks one that is down without knowing. With `includeDirect`,
 * Direct is the first choice and null selects it.
 */
export const EgressGatewayPicker = ({
  id,
  value,
  options,
  includeDirect = false,
  disabled = false,
  onValueChange,
  'aria-describedby': describedBy,
  'aria-invalid': invalid
}: {
  id?: string
  /** The chosen gateway id; null is Direct, or nothing chosen yet without `includeDirect`. */
  value: string | null
  options: EgressGatewayOption[]
  includeDirect?: boolean
  disabled?: boolean
  onValueChange: (gatewayId: string | null) => void
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) => {
  let selected = value ?? ''
  if (value === null && includeDirect) selected = directValue
  return (
    <Select
      id={id}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      value={selected}
      disabled={disabled}
      onValueChange={next => onValueChange(next === directValue ? null : next)}
    >
      <SelectTrigger className='w-full'>
        <SelectValue placeholder='Choose a gateway' />
      </SelectTrigger>
      <SelectContent>
        {includeDirect ? <SelectItem value={directValue}>{directRouteLabel}</SelectItem> : null}
        {options.map(option => {
          const state = egressGatewayStatePresentation(option.state)
          return (
            <SelectItem
              key={option.id}
              value={option.id}
              label={egressGatewayOptionLabel(option)}
            >
              <span className='min-w-0 truncate'>{option.name}</span>
              <DataGridStatus
                tone={state.tone}
                className='shrink-0 text-xs text-foreground-muted'
              >
                {state.label}
              </DataGridStatus>
            </SelectItem>
          )
        })}
      </SelectContent>
    </Select>
  )
}
