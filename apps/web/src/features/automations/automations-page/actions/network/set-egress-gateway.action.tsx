'use client'

import { useEffect, useState } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { egressGatewayStatePresentation } from '@/shared/model/network/egress-gateway-state'
import { AutomationActionField } from '../../steps/value-ref/automation-input-bindings'
import { SelectField } from '../shared/action-fields'
import { booleanInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'

const directValue = '__direct__'

/** The gateway name or ID the step routes through; null is Direct, undefined is a runtime binding. */
const gatewayValue = (input: Record<string, unknown>) => {
  if (input.gateway === null || input.gateway === undefined) return null
  if (typeof input.gateway === 'string') return input.gateway.trim() || null
  return undefined
}

const findOption = (options: EgressGatewayOption[], gateway: string) =>
  options.find(option => option.id === gateway) ?? options.find(option => option.name === gateway)

type GatewayOptions =
  { status: 'loading' } | { status: 'loaded'; options: EgressGatewayOption[] } | { status: 'failed'; message: string }

const useGatewayOptions = () => {
  const [state, setState] = useState<GatewayOptions>({ status: 'loading' })
  useEffect(() => {
    let active = true
    void import('@/server/orchestrator/egress-gateways/options-actions')
      .then(({ listEgressGatewayOptionsAction }) => listEgressGatewayOptionsAction())
      .then(result => {
        if (!active) return
        setState(
          result.ok ? { status: 'loaded', options: result.data } : { status: 'failed', message: result.error.message }
        )
      })
      .catch(() => {
        if (active) setState({ status: 'failed', message: 'Could not load egress gateways.' })
      })
    return () => {
      active = false
    }
  }, [])
  return state
}

/** The problem with the chosen gateway, if the picker can tell. */
const egressGatewayIssue = (gateway: string | null | undefined, options: GatewayOptions) => {
  if (!gateway || options.status !== 'loaded') return undefined
  const option = findOption(options.options, gateway)
  if (!option) return `No egress gateway is named “${gateway}”. Runs fail until you choose another one.`
  if (option.state === 'connected') return undefined
  const state = egressGatewayStatePresentation(option.state).label.toLowerCase()
  return `${option.name} is ${state}. The step waits up to a minute for it to connect.`
}

function SetEgressGatewayEditor({ input, patchInput }: AutomationActionEditorProps) {
  const options = useGatewayOptions()
  const gateway = gatewayValue(input)
  const loaded = options.status === 'loaded' ? options.options : []
  const current = typeof gateway === 'string' ? findOption(loaded, gateway) : undefined
  const missing = typeof gateway === 'string' && !current
  let description = 'The device returns to its previous route when the run ends, is canceled or the server restarts.'
  if (options.status === 'failed') description = options.message
  else if (options.status === 'loading') description = 'Loading egress gateways…'

  return (
    <div className='grid gap-3'>
      <AutomationActionField
        field='gateway'
        label='Internet route'
        description={description}
        error={egressGatewayIssue(gateway, options)}
      >
        <Select
          value={gateway === null ? directValue : (current?.name ?? gateway ?? '')}
          onValueChange={value =>
            patchInput(value === directValue ? { gateway: null, waitForExitIpChange: false } : { gateway: value })
          }
        >
          <SelectTrigger
            className='w-full'
            aria-label='Internet route'
          >
            <SelectValue placeholder='Choose a route' />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={directValue}>Direct</SelectItem>
            {loaded.map(option => (
              <SelectItem
                key={option.id}
                value={option.name}
              >
                {option.state === 'connected'
                  ? option.name
                  : `${option.name} · ${egressGatewayStatePresentation(option.state).label}`}
              </SelectItem>
            ))}
            {missing && gateway && <SelectItem value={gateway}>{gateway} · Not found</SelectItem>}
          </SelectContent>
        </Select>
      </AutomationActionField>
      {gateway !== null && (
        <SelectField
          field='waitForExitIpChange'
          label='Finish when'
          value={booleanInputValue(input, 'waitForExitIpChange') ? 'exit-ip' : 'connected'}
          options={[
            { value: 'connected', label: 'The gateway is connected' },
            { value: 'exit-ip', label: 'The exit IP has changed' }
          ]}
          onChange={value => patchInput({ waitForExitIpChange: value === 'exit-ip' })}
        />
      )}
    </div>
  )
}

export const setEgressGatewayAction: AutomationActionDefinition = {
  uses: 'container.network.setEgressGateway',
  category: 'Network',
  iconKey: 'route',
  defaultInput: () => ({ gateway: null, waitForExitIpChange: false }),
  normalizeInput: input => {
    const gateway = gatewayValue(input) ?? null
    return { gateway, waitForExitIpChange: gateway !== null && booleanInputValue(input, 'waitForExitIpChange') }
  },
  summary: input => {
    const gateway = gatewayValue(input)
    if (gateway === null) return 'Route Direct for this run'
    if (gateway === undefined) return 'Route through the bound gateway'
    return booleanInputValue(input, 'waitForExitIpChange')
      ? `Route through ${gateway}, then wait for a new exit IP`
      : `Route through ${gateway} for this run`
  },
  renderEditor: props => <SetEgressGatewayEditor {...props} />
}
