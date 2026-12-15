'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useFailureText } from '@/hooks/use-failure-text'
import { ActionResultError } from '@/shared/actions/action-result'
import { AutomationActionField } from '../../steps/value-ref/automation-input-bindings'
import { SelectField } from '../shared/action-fields'
import { booleanInputValue } from '../shared/input-values'
import type {
  AutomationActionDefinition,
  AutomationActionEditorProps,
  AutomationActionTranslator
} from '../automation-action-definition'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'

const directValue = '__direct__'

/** The gateway name or ID the step routes through; null is Direct, undefined is a runtime binding. */
const gatewayValue = (input: Record<string, unknown>) => {
  if (input.gateway === null || input.gateway === undefined) return null
  if (typeof input.gateway === 'string') return input.gateway.trim() || null
  return undefined
}

/** ICU select keys cannot contain hyphens, so `tunnel-down` is looked up as `tunnelDown`. */
const stateKey = (state: string) => state.replace(/-(\w)/g, (_match: string, letter: string) => letter.toUpperCase())

const findOption = (options: EgressGatewayOption[], gateway: string) =>
  options.find(option => option.id === gateway) ?? options.find(option => option.name === gateway)

type GatewayOptions =
  | { status: 'loading' }
  | { status: 'loaded'; options: EgressGatewayOption[] }
  | { status: 'failed'; message: string | null }

const useGatewayOptions = () => {
  const failureText = useFailureText()
  const [state, setState] = useState<GatewayOptions>({ status: 'loading' })
  useEffect(() => {
    let active = true
    void import('@/server/orchestrator/egress-gateways/options-actions')
      .then(({ listEgressGatewayOptionsAction }) => listEgressGatewayOptionsAction())
      .then(result => {
        if (!active) return
        setState(
          result.ok
            ? { status: 'loaded', options: result.data }
            : { status: 'failed', message: failureText.message(new ActionResultError(result.error)) }
        )
      })
      .catch(() => {
        if (active) setState({ status: 'failed', message: null })
      })
    return () => {
      active = false
    }
  }, [failureText])
  return state
}

/** The problem with the chosen gateway, if the picker can tell. */
const egressGatewayIssue = (
  t: AutomationActionTranslator,
  gateway: string | null | undefined,
  options: GatewayOptions
) => {
  if (!gateway || options.status !== 'loaded') return undefined
  const option = findOption(options.options, gateway)
  if (!option) return t('egressGateway.notFoundIssue', { gateway })
  if (option.state === 'connected') return undefined
  return t('egressGateway.notConnectedIssue', { name: option.name, state: stateKey(option.state) })
}

function SetEgressGatewayEditor({ input, patchInput }: AutomationActionEditorProps) {
  const t = useTranslations('automationActions')
  const options = useGatewayOptions()
  const gateway = gatewayValue(input)
  const loaded = options.status === 'loaded' ? options.options : []
  const current = typeof gateway === 'string' ? findOption(loaded, gateway) : undefined
  const missing = typeof gateway === 'string' && !current
  let description = t('egressGateway.restoreHint')
  if (options.status === 'failed') description = options.message ?? t('egressGateway.loadFailed')
  else if (options.status === 'loading') description = t('egressGateway.loading')

  return (
    <div className='grid gap-3'>
      <AutomationActionField
        field='gateway'
        label={t('egressGateway.route')}
        description={description}
        error={egressGatewayIssue(t, gateway, options)}
      >
        <Select
          value={gateway === null ? directValue : (current?.name ?? gateway ?? '')}
          onValueChange={value =>
            patchInput(value === directValue ? { gateway: null, waitForExitIpChange: false } : { gateway: value })
          }
        >
          <SelectTrigger
            className='w-full'
            aria-label={t('egressGateway.route')}
          >
            <SelectValue placeholder={t('egressGateway.choose')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={directValue}>{t('egressGateway.direct')}</SelectItem>
            {loaded.map(option => (
              <SelectItem
                key={option.id}
                value={option.name}
              >
                {option.state === 'connected'
                  ? option.name
                  : `${option.name} · ${t('egressGateway.stateLabel', { state: stateKey(option.state) })}`}
              </SelectItem>
            ))}
            {missing && gateway && <SelectItem value={gateway}>{t('egressGateway.notFound', { gateway })}</SelectItem>}
          </SelectContent>
        </Select>
      </AutomationActionField>
      {gateway !== null && (
        <SelectField
          field='waitForExitIpChange'
          label={t('egressGateway.finishWhen')}
          value={booleanInputValue(input, 'waitForExitIpChange') ? 'exit-ip' : 'connected'}
          options={[
            { value: 'connected', label: t('egressGateway.connected') },
            { value: 'exit-ip', label: t('egressGateway.exitIp') }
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
  summary: (input, t) => {
    const gateway = gatewayValue(input)
    if (gateway === null) return t('egressGateway.summaryDirect')
    if (gateway === undefined) return t('egressGateway.summaryBound')
    return booleanInputValue(input, 'waitForExitIpChange')
      ? t('egressGateway.summaryWait', { gateway })
      : t('egressGateway.summaryRoute', { gateway })
  },
  renderEditor: props => <SetEgressGatewayEditor {...props} />
}
