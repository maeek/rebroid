'use client'

import { createElement, useRef, useState } from 'react'
import {
  IconArrowsSplit2,
  IconBuildingBridge2,
  IconCode,
  IconLockOpen,
  IconPlugConnected,
  IconPlus,
  IconRoute,
  IconShieldLock,
  IconTrash,
  IconWorldShare
} from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { NumberInput } from '@/components/ui/number-input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { updateVirtualMachineNetworkConfigAction } from '@/server/orchestrator/virtual-machines/actions/network-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { SettingsBlock, SettingsField, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { EditableCell, EditableRow, EditableRows, TokenInput } from './network-config-fields'
import { NetworkRestartNotice } from './network-restart-notice'
import {
  changedSections,
  cidrOf,
  directModes,
  emptyIp,
  errorAt,
  kindHasAddresses,
  localErrors,
  networkKindOf,
  nextFreeAddress,
  numberOrNull,
  parseCidr,
  suggestedRange,
  withKind,
  type DirectMode,
  type FieldErrors,
  type NetworkIp,
  type NetworkKind,
  type NetworkPortGroup,
  type NetworkRate,
  type NetworkSettings
} from './network-settings-model'
import { NetworkSubnetMap } from './network-subnet-map'
import type { VirtualMachineNetwork, VirtualMachineNetworkConfig } from '@/shared/contracts/virtual-machines'
import type { Route } from 'next'

const kindIcons = {
  nat: IconWorldShare,
  route: IconRoute,
  open: IconLockOpen,
  isolated: IconShieldLock,
  bridge: IconBuildingBridge2,
  direct: IconPlugConnected
} as const satisfies Record<NetworkKind, unknown>

const errorCodes = new Set(['invalid', 'required', 'duplicate', 'outside', 'not_allowed'])

/** The orchestrator names a refused setting by its path in the settings, the request check by its path in the request. */
const settingErrors = (errors: FieldErrors): FieldErrors =>
  Object.fromEntries(Object.entries(errors).map(([path, codes]) => [path.replace(/^settings\./, ''), codes]))

type Update = (change: (settings: NetworkSettings) => NetworkSettings) => void

const useErrorText = (errors: FieldErrors) => {
  const t = useTranslations('virtualMachines.admin.networks.config.errors')
  return (path: string, nested = false) => {
    const code = errorAt(errors, path, nested)
    if (!code) return undefined
    return t(errorCodes.has(code) ? (code as 'invalid') : 'invalid')
  }
}

const setIp = (settings: NetworkSettings, index: number, change: (ip: NetworkIp) => NetworkIp): NetworkSettings => ({
  ...settings,
  ips: settings.ips.map((ip, at) => (at === index ? change(ip) : ip))
})

const RateFields = ({
  label,
  rate,
  path,
  disabled,
  errorText,
  onChange
}: {
  label: string
  rate: NetworkRate | null
  path: string
  disabled: boolean
  errorText: (path: string) => string | undefined
  onChange: (rate: NetworkRate | null) => void
}) => {
  const t = useTranslations('virtualMachines.admin.networks.config.limits')
  const set = (key: keyof NetworkRate, text: string) => {
    const value = numberOrNull(text)
    if (key === 'average' && value === null) {
      onChange(null)
      return
    }
    onChange({ average: rate?.average ?? 0, peak: rate?.peak ?? null, burst: rate?.burst ?? null, [key]: value })
  }
  const error = errorText(`${path}.average`) ?? errorText(`${path}.peak`) ?? errorText(`${path}.burst`)
  return (
    <SettingsField
      label={label}
      description={t('rateHint')}
      error={error}
      wide
    >
      <div className='grid w-full grid-cols-3 gap-2 sm:w-[29rem]'>
        {(['average', 'peak', 'burst'] as const).map(key => (
          <label
            key={key}
            className='grid min-w-0 gap-1'
          >
            <span className='px-1 text-xs text-foreground-muted'>{t(key)}</span>
            <NumberInput
              aria-label={`${label}: ${t(key)}`}
              placeholder={key === 'average' ? t('unlimited') : '—'}
              unit={key === 'burst' ? 'KiB' : 'KiB/s'}
              min={1}
              disabled={disabled || (key !== 'average' && !rate)}
              className='w-full'
              value={rate?.[key] ?? ''}
              onChange={event => set(key, event.target.value)}
            />
          </label>
        ))}
      </div>
    </SettingsField>
  )
}

const ConnectionSection = ({
  settings,
  kind,
  directMode,
  disabled,
  errorText,
  update,
  onKind,
  onDirectMode
}: {
  settings: NetworkSettings
  kind: NetworkKind
  directMode: DirectMode
  disabled: boolean
  errorText: (path: string, nested?: boolean) => string | undefined
  update: Update
  onKind: (kind: NetworkKind) => void
  onDirectMode: (mode: DirectMode) => void
}) => {
  const t = useTranslations('virtualMachines.admin.networks.config')
  const cards = (['nat', 'route', 'open', 'isolated', 'bridge', 'direct'] as const).map(value => ({
    value,
    leading: createElement(kindIcons[value]),
    title: t(`kinds.${value}.title`),
    detail: t(`kinds.${value}.description`)
  }))
  const routed = kind === 'nat' || kind === 'route' || kind === 'open'
  return (
    <SettingsSection
      title={t('sections.connection')}
      description={t('sections.connectionHint')}
    >
      <SettingsBlock>
        <ChoiceTiles
          label={t('sections.connection')}
          value={kind}
          options={cards}
          disabled={disabled}
          onValueChange={onKind}
          className='@min-[36rem]/settings-panel:grid-cols-2 @min-[60rem]/settings-panel:grid-cols-3'
        />
      </SettingsBlock>
      {routed ? (
        <SettingsField
          label={t('fields.device')}
          description={t('fields.deviceHint')}
          error={errorText('forward.device')}
        >
          <Input
            className='w-44 font-mono'
            placeholder={t('fields.anyInterface')}
            disabled={disabled}
            value={settings.forward.device ?? ''}
            onChange={event =>
              update(next => ({ ...next, forward: { ...next.forward, device: event.target.value || null } }))
            }
          />
        </SettingsField>
      ) : null}
      {kind === 'nat' ? (
        <SettingsField
          label={t('fields.natPorts')}
          description={t('fields.natPortsHint')}
          error={errorText('forward.natPorts', true)}
        >
          <div className='flex items-center gap-2'>
            {(['start', 'end'] as const).map(edge => (
              <Input
                key={edge}
                type='number'
                aria-label={t(`fields.natPorts${edge === 'start' ? 'Start' : 'End'}`)}
                className='w-24 tabular-nums'
                min={1}
                max={65535}
                placeholder={edge === 'start' ? '1024' : '65535'}
                disabled={disabled}
                value={settings.forward.natPorts?.[edge] ?? ''}
                onChange={event =>
                  update(next => {
                    const ports = {
                      start: next.forward.natPorts?.start ?? 1024,
                      end: next.forward.natPorts?.end ?? 65535
                    }
                    const value = numberOrNull(event.target.value)
                    const natPorts = value === null ? null : { ...ports, [edge]: value }
                    return { ...next, forward: { ...next.forward, natPorts } }
                  })
                }
              />
            ))}
          </div>
        </SettingsField>
      ) : null}
      {kind === 'direct' ? (
        <>
          <SettingsField
            label={t('fields.directMode')}
            description={t(`directModes.${directMode}`)}
          >
            <SegmentedControl
              aria-label={t('fields.directMode')}
              value={directMode}
              disabled={disabled}
              options={directModes.map(mode => ({ value: mode, label: t(`directModeLabels.${mode}`) }))}
              onValueChange={onDirectMode}
            />
          </SettingsField>
          <SettingsField
            label={t('fields.interfaces')}
            description={t('fields.interfacesHint')}
            error={errorText('forward.interfaces', true)}
            wide
          >
            <TokenInput
              label={t('fields.interfaces')}
              placeholder={t('fields.interfacesPlaceholder')}
              values={settings.forward.interfaces}
              disabled={disabled}
              invalid={Boolean(errorText('forward.interfaces', true))}
              onChange={interfaces => update(next => ({ ...next, forward: { ...next.forward, interfaces } }))}
            />
          </SettingsField>
        </>
      ) : null}
    </SettingsSection>
  )
}

const BridgeSection = ({
  settings,
  kind,
  disabled,
  errorText,
  update
}: {
  settings: NetworkSettings
  kind: NetworkKind
  disabled: boolean
  errorText: (path: string) => string | undefined
  update: Update
}) => {
  const t = useTranslations('virtualMachines.admin.networks.config')
  const hostBridge = kind === 'bridge'
  return (
    <SettingsSection title={t(hostBridge ? 'sections.hostBridge' : 'sections.bridge')}>
      <SettingsField
        label={t(hostBridge ? 'fields.hostBridge' : 'fields.bridgeName')}
        description={t(hostBridge ? 'fields.hostBridgeHint' : 'fields.bridgeNameHint')}
        error={errorText('bridge.name')}
      >
        <Input
          className='w-44 font-mono'
          placeholder={hostBridge ? 'br0' : 'virbr1'}
          disabled={disabled}
          value={settings.bridge.name ?? ''}
          onChange={event =>
            update(next => ({ ...next, bridge: { ...next.bridge, name: event.target.value || null } }))
          }
        />
      </SettingsField>
      {hostBridge ? null : (
        <>
          <SettingsField
            label={t('fields.stp')}
            description={t('fields.stpHint')}
          >
            <Switch
              aria-label={t('fields.stp')}
              disabled={disabled}
              checked={settings.bridge.stp}
              onCheckedChange={stp => update(next => ({ ...next, bridge: { ...next.bridge, stp } }))}
            />
          </SettingsField>
          <SettingsField
            label={t('fields.delay')}
            description={t('fields.delayHint')}
            error={errorText('bridge.delay')}
          >
            <NumberInput
              aria-label={t('fields.delay')}
              unit='s'
              min={0}
              max={300}
              placeholder='0'
              disabled={disabled}
              className='w-32'
              value={settings.bridge.delay ?? ''}
              onChange={event =>
                update(next => ({ ...next, bridge: { ...next.bridge, delay: numberOrNull(event.target.value) } }))
              }
            />
          </SettingsField>
        </>
      )}
      <SettingsField
        label={t('fields.mtu')}
        description={t('fields.mtuHint')}
        error={errorText('mtu')}
      >
        <NumberInput
          aria-label={t('fields.mtu')}
          unit={t('fields.bytes')}
          min={68}
          max={65535}
          placeholder='1500'
          disabled={disabled}
          className='w-36'
          value={settings.mtu ?? ''}
          onChange={event => update(next => ({ ...next, mtu: numberOrNull(event.target.value) }))}
        />
      </SettingsField>
    </SettingsSection>
  )
}

const IpRange = ({
  ip,
  index,
  count,
  disabled,
  errorText,
  update
}: {
  ip: NetworkIp
  index: number
  count: number
  disabled: boolean
  errorText: (path: string, nested?: boolean) => string | undefined
  update: Update
}) => {
  const t = useTranslations('virtualMachines.admin.networks.config.addressing')
  // What was typed, and the range it was typed for: rows that move or a discard show the range's own value again.
  const [typed, setTyped] = useState<{ text: string; for: string } | null>(null)
  const cidr = typed && typed.for === cidrOf(ip) ? typed.text : cidrOf(ip)
  const path = `ips.${index}`
  const change = (next: (ip: NetworkIp) => NetworkIp) => update(settings => setIp(settings, index, next))
  const dhcp = ip.dhcp
  const isIpv4 = ip.family === 'ipv4'
  return (
    <SettingsSection
      title={
        <span className='flex items-center gap-2'>
          {t('range', { number: index + 1 })}
          <Badge variant='neutral'>{t(`family.${ip.family}`)}</Badge>
        </span>
      }
      actions={
        <Button
          type='button'
          variant='danger-ghost'
          size='sm'
          disabled={disabled}
          onClick={() => update(settings => ({ ...settings, ips: settings.ips.filter((_, at) => at !== index) }))}
        >
          <IconTrash className='size-4' />
          {t('removeRange')}
        </Button>
      }
    >
      <SettingsField
        label={t('address')}
        description={t(isIpv4 ? 'addressHint' : 'addressHint6')}
        error={errorText(`${path}.address`) ?? errorText(`${path}.prefix`)}
      >
        <Input
          aria-label={t('address')}
          className='w-56 font-mono'
          disabled={disabled}
          value={cidr}
          aria-invalid={Boolean(errorText(`${path}.address`)) || undefined}
          onChange={event => {
            const text = event.target.value
            // An unfinished value is kept as an invalid range, so the draft cannot be saved with the old one.
            const next = parseCidr(text) ?? { address: text.trim(), prefix: Number.NaN }
            setTyped({ text, for: cidrOf(next) })
            change(current => ({ ...current, ...next }))
          }}
        />
      </SettingsField>
      {isIpv4 ? (
        <SettingsBlock>
          <NetworkSubnetMap ip={ip} />
        </SettingsBlock>
      ) : null}
      <SettingsField
        label={t('dhcp')}
        description={t(count > 1 ? 'dhcpHintMany' : 'dhcpHint')}
        error={errorText(`${path}.dhcp`)}
      >
        <Switch
          aria-label={t('dhcp')}
          disabled={disabled}
          checked={dhcp !== null}
          onCheckedChange={on =>
            change(current => ({
              ...current,
              dhcp: on ? { ranges: isIpv4 ? [suggestedRange(current)] : [], hosts: [] } : null
            }))
          }
        />
      </SettingsField>
      {dhcp ? (
        <>
          <SettingsBlock className='grid gap-3'>
            <div className='grid gap-0.5'>
              <p className='text-sm font-medium'>{t('pools')}</p>
              <p className='text-xs text-foreground-muted'>{t('poolsHint')}</p>
            </div>
            <EditableRows
              columns={[{ label: t('start') }, { label: t('end') }]}
              empty={t('noPools')}
              footer={
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  className='justify-self-start'
                  disabled={disabled}
                  onClick={() =>
                    change(current => ({
                      ...current,
                      dhcp: {
                        ...dhcp,
                        ranges: [...dhcp.ranges, isIpv4 ? suggestedRange(current) : { start: '', end: '' }]
                      }
                    }))
                  }
                >
                  <IconPlus className='size-4' />
                  {t('addPool')}
                </Button>
              }
            >
              {dhcp.ranges.map((range, rangeIndex) => {
                const rangePath = `${path}.dhcp.ranges.${rangeIndex}`
                const setRange = (key: 'start' | 'end', value: string) =>
                  change(current => ({
                    ...current,
                    dhcp: {
                      ...dhcp,
                      ranges: dhcp.ranges.map((item, at) => (at === rangeIndex ? { ...item, [key]: value } : item))
                    }
                  }))
                return (
                  <EditableRow key={rangeIndex}>
                    {(['start', 'end'] as const).map(key => (
                      <EditableCell
                        key={key}
                        error={errorText(`${rangePath}.${key}`)}
                      >
                        <Input
                          aria-label={`${t(key)} ${rangeIndex + 1}`}
                          className='font-mono'
                          disabled={disabled}
                          value={range[key]}
                          onChange={event => setRange(key, event.target.value)}
                        />
                      </EditableCell>
                    ))}
                    <RemoveButton
                      label={t('removePool', { number: rangeIndex + 1 })}
                      disabled={disabled}
                      onClick={() =>
                        change(current => ({
                          ...current,
                          dhcp: { ...dhcp, ranges: dhcp.ranges.filter((_, at) => at !== rangeIndex) }
                        }))
                      }
                    />
                  </EditableRow>
                )
              })}
            </EditableRows>
          </SettingsBlock>
          <SettingsBlock className='grid gap-3'>
            <div className='grid gap-0.5'>
              <p className='text-sm font-medium'>{t('reservations')}</p>
              <p className='text-xs text-foreground-muted'>{t(isIpv4 ? 'reservationsHint' : 'reservationsHint6')}</p>
            </div>
            <EditableRows
              columns={[...(isIpv4 ? [{ label: t('mac') }] : []), { label: t('hostname') }, { label: t('ip') }]}
              empty={t('noReservations')}
              footer={
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  className='justify-self-start'
                  disabled={disabled}
                  onClick={() =>
                    change(current => ({
                      ...current,
                      dhcp: { ...dhcp, hosts: [...dhcp.hosts, { mac: null, name: null, ip: nextFreeAddress(current) }] }
                    }))
                  }
                >
                  <IconPlus className='size-4' />
                  {t('addReservation')}
                </Button>
              }
            >
              {dhcp.hosts.map((host, hostIndex) => {
                const hostPath = `${path}.dhcp.hosts.${hostIndex}`
                const setHost = (key: 'mac' | 'name' | 'ip', value: string) =>
                  change(current => ({
                    ...current,
                    dhcp: {
                      ...dhcp,
                      hosts: dhcp.hosts.map((item, at) =>
                        at === hostIndex ? { ...item, [key]: key === 'ip' ? value : value || null } : item
                      )
                    }
                  }))
                return (
                  <EditableRow key={hostIndex}>
                    {isIpv4 ? (
                      <EditableCell error={errorText(`${hostPath}.mac`)}>
                        <Input
                          aria-label={`${t('mac')} ${hostIndex + 1}`}
                          className='font-mono'
                          placeholder='52:54:00:…'
                          disabled={disabled}
                          value={host.mac ?? ''}
                          onChange={event => setHost('mac', event.target.value.toLowerCase())}
                        />
                      </EditableCell>
                    ) : null}
                    <EditableCell error={errorText(`${hostPath}.name`)}>
                      <Input
                        aria-label={`${t('hostname')} ${hostIndex + 1}`}
                        placeholder={isIpv4 ? t('optional') : undefined}
                        disabled={disabled}
                        value={host.name ?? ''}
                        onChange={event => setHost('name', event.target.value)}
                      />
                    </EditableCell>
                    <EditableCell error={errorText(`${hostPath}.ip`)}>
                      <Input
                        aria-label={`${t('ip')} ${hostIndex + 1}`}
                        className='font-mono'
                        disabled={disabled}
                        value={host.ip}
                        onChange={event => setHost('ip', event.target.value)}
                      />
                    </EditableCell>
                    <RemoveButton
                      label={t('removeReservation', { number: hostIndex + 1 })}
                      disabled={disabled}
                      onClick={() =>
                        change(current => ({
                          ...current,
                          dhcp: { ...dhcp, hosts: dhcp.hosts.filter((_, at) => at !== hostIndex) }
                        }))
                      }
                    />
                  </EditableRow>
                )
              })}
            </EditableRows>
          </SettingsBlock>
        </>
      ) : null}
    </SettingsSection>
  )
}

const RemoveButton = ({ label, disabled, onClick }: { label: string; disabled: boolean; onClick: () => void }) => (
  <Button
    type='button'
    variant='ghost'
    size='icon-md'
    aria-label={label}
    className='shrink-0 text-foreground-muted hover:text-danger'
    disabled={disabled}
    onClick={onClick}
  >
    <IconTrash className='size-4' />
  </Button>
)

const DnsSection = ({
  settings,
  disabled,
  errorText,
  update
}: {
  settings: NetworkSettings
  disabled: boolean
  errorText: (path: string, nested?: boolean) => string | undefined
  update: Update
}) => {
  const t = useTranslations('virtualMachines.admin.networks.config.dns')
  const { dns, domain } = settings
  const setDns = (change: Partial<NetworkSettings['dns']>) =>
    update(next => ({ ...next, dns: { ...next.dns, ...change } }))
  return (
    <SettingsSection
      title={t('title')}
      description={t('hint')}
    >
      <SettingsField
        label={t('enabled')}
        description={t('enabledHint')}
      >
        <Switch
          aria-label={t('enabled')}
          disabled={disabled}
          checked={dns.enabled}
          onCheckedChange={enabled => setDns({ enabled })}
        />
      </SettingsField>
      {dns.enabled ? (
        <>
          <SettingsField
            label={t('domain')}
            description={t('domainHint')}
            error={errorText('domain.name')}
          >
            <Input
              className='w-56 font-mono'
              placeholder={t('domainPlaceholder')}
              disabled={disabled}
              value={domain.name ?? ''}
              onChange={event =>
                update(next => ({ ...next, domain: { ...next.domain, name: event.target.value || null } }))
              }
            />
          </SettingsField>
          <SettingsField
            label={t('localOnly')}
            description={t('localOnlyHint')}
          >
            <Switch
              aria-label={t('localOnly')}
              disabled={disabled || !domain.name}
              checked={domain.localOnly}
              onCheckedChange={localOnly => update(next => ({ ...next, domain: { ...next.domain, localOnly } }))}
            />
          </SettingsField>
          <SettingsField
            label={t('forwarders')}
            description={t('forwardersHint')}
            error={errorText('dns.forwarders', true)}
            wide
          >
            <TokenInput
              label={t('forwarders')}
              placeholder='1.1.1.1'
              values={dns.forwarders}
              disabled={disabled}
              invalid={Boolean(errorText('dns.forwarders', true))}
              onChange={forwarders => setDns({ forwarders })}
            />
          </SettingsField>
          <SettingsBlock className='grid gap-3'>
            <div className='grid gap-0.5'>
              <p className='text-sm font-medium'>{t('hosts')}</p>
              <p className='text-xs text-foreground-muted'>{t('hostsHint')}</p>
            </div>
            <EditableRows
              columns={[{ label: t('ip') }, { label: t('hostnames'), className: 'flex-[2]' }]}
              empty={t('noHosts')}
              footer={
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  className='justify-self-start'
                  disabled={disabled}
                  onClick={() => setDns({ hosts: [...dns.hosts, { ip: '', hostnames: [] }] })}
                >
                  <IconPlus className='size-4' />
                  {t('addHost')}
                </Button>
              }
            >
              {dns.hosts.map((host, index) => (
                <EditableRow key={index}>
                  <EditableCell error={errorText(`dns.hosts.${index}.ip`)}>
                    <Input
                      aria-label={`${t('ip')} ${index + 1}`}
                      className='font-mono'
                      disabled={disabled}
                      value={host.ip}
                      onChange={event =>
                        setDns({
                          hosts: dns.hosts.map((item, at) =>
                            at === index ? { ...item, ip: event.target.value } : item
                          )
                        })
                      }
                    />
                  </EditableCell>
                  <EditableCell
                    className='flex-[2]'
                    error={errorText(`dns.hosts.${index}.hostnames`, true)}
                  >
                    <TokenInput
                      label={`${t('hostnames')} ${index + 1}`}
                      placeholder={t('hostnamePlaceholder')}
                      values={host.hostnames}
                      disabled={disabled}
                      onChange={hostnames =>
                        setDns({ hosts: dns.hosts.map((item, at) => (at === index ? { ...item, hostnames } : item)) })
                      }
                    />
                  </EditableCell>
                  <RemoveButton
                    label={t('removeHost', { number: index + 1 })}
                    disabled={disabled}
                    onClick={() => setDns({ hosts: dns.hosts.filter((_, at) => at !== index) })}
                  />
                </EditableRow>
              ))}
            </EditableRows>
          </SettingsBlock>
        </>
      ) : null}
    </SettingsSection>
  )
}

const LimitsSection = ({
  settings,
  disabled,
  errorText,
  update
}: {
  settings: NetworkSettings
  disabled: boolean
  errorText: (path: string, nested?: boolean) => string | undefined
  update: Update
}) => {
  const t = useTranslations('virtualMachines.admin.networks.config.limits')
  const setGroup = (index: number, change: Partial<NetworkPortGroup>) =>
    update(next => ({
      ...next,
      portGroups: next.portGroups.map((group, at) => {
        if (at === index) return { ...group, ...change }
        return change.isDefault ? { ...group, isDefault: false } : group
      })
    }))
  return (
    <SettingsSection
      title={t('title')}
      description={t('hint')}
    >
      {(['inbound', 'outbound'] as const).map(direction => (
        <RateFields
          key={direction}
          label={t(direction)}
          rate={settings.bandwidth[direction]}
          path={`bandwidth.${direction}`}
          disabled={disabled}
          errorText={errorText}
          onChange={rate => update(next => ({ ...next, bandwidth: { ...next.bandwidth, [direction]: rate } }))}
        />
      ))}
      <SettingsBlock className='grid gap-3'>
        <div className='grid gap-0.5'>
          <p className='text-sm font-medium'>{t('portGroups')}</p>
          <p className='text-xs text-foreground-muted'>{t('portGroupsHint')}</p>
        </div>
        <EditableRows
          columns={[
            { label: t('groupName') },
            { label: t('vlan'), className: 'max-w-28' },
            { label: t('groupInbound') },
            { label: t('groupOutbound') },
            { label: t('default'), className: 'max-w-20' }
          ]}
          empty={t('noPortGroups')}
          footer={
            <Button
              type='button'
              variant='secondary'
              size='sm'
              className='justify-self-start'
              disabled={disabled}
              onClick={() =>
                update(next => ({
                  ...next,
                  portGroups: [
                    ...next.portGroups,
                    { name: '', isDefault: next.portGroups.length === 0, vlanTag: null, bandwidth: null }
                  ]
                }))
              }
            >
              <IconPlus className='size-4' />
              {t('addPortGroup')}
            </Button>
          }
        >
          {settings.portGroups.map((group, index) => {
            const path = `portGroups.${index}`
            const setAverage = (direction: 'inbound' | 'outbound', text: string) => {
              const value = numberOrNull(text)
              const bandwidth = {
                inbound: group.bandwidth?.inbound ?? null,
                outbound: group.bandwidth?.outbound ?? null,
                [direction]: value === null ? null : { average: value, peak: null, burst: null }
              }
              setGroup(index, { bandwidth: bandwidth.inbound || bandwidth.outbound ? bandwidth : null })
            }
            return (
              <EditableRow key={index}>
                <EditableCell error={errorText(`${path}.name`)}>
                  <Input
                    aria-label={`${t('groupName')} ${index + 1}`}
                    disabled={disabled}
                    value={group.name}
                    onChange={event => setGroup(index, { name: event.target.value })}
                  />
                </EditableCell>
                <EditableCell
                  className='max-w-28'
                  error={errorText(`${path}.vlanTag`)}
                >
                  <Input
                    type='number'
                    aria-label={`${t('vlan')} ${index + 1}`}
                    placeholder='—'
                    min={0}
                    max={4095}
                    disabled={disabled}
                    value={group.vlanTag ?? ''}
                    onChange={event => setGroup(index, { vlanTag: numberOrNull(event.target.value) })}
                  />
                </EditableCell>
                {(['inbound', 'outbound'] as const).map(direction => (
                  <EditableCell
                    key={direction}
                    error={errorText(`${path}.bandwidth.${direction}`, true)}
                  >
                    <NumberInput
                      aria-label={`${t(direction === 'inbound' ? 'groupInbound' : 'groupOutbound')} ${index + 1}`}
                      unit='KiB/s'
                      placeholder={t('unlimited')}
                      min={1}
                      className='w-full'
                      steppers={false}
                      disabled={disabled}
                      value={group.bandwidth?.[direction]?.average ?? ''}
                      onChange={event => setAverage(direction, event.target.value)}
                    />
                  </EditableCell>
                ))}
                <EditableCell className='max-w-20 items-center pt-2'>
                  <Switch
                    aria-label={`${t('default')} ${index + 1}`}
                    disabled={disabled}
                    checked={group.isDefault}
                    onCheckedChange={isDefault => setGroup(index, { isDefault })}
                  />
                </EditableCell>
                <RemoveButton
                  label={t('removePortGroup', { number: index + 1 })}
                  disabled={disabled}
                  onClick={() =>
                    update(next => ({ ...next, portGroups: next.portGroups.filter((_, at) => at !== index) }))
                  }
                />
              </EditableRow>
            )
          })}
        </EditableRows>
      </SettingsBlock>
    </SettingsSection>
  )
}

/**
 * Edits a network's stored definition with the same draft-and-save flow as a machine's hardware: every change waits
 * in the draft until it is saved as one redefinition against the revision that was read. A running network takes
 * what libvirt can change live at once; the rest waits for a restart, which the page then offers.
 */
export const NetworkConfigEditor = ({
  network,
  config,
  attachedCount
}: {
  network: VirtualMachineNetwork
  config: VirtualMachineNetworkConfig & { settings: NetworkSettings }
  /** Machines with an interface on the network, for the restart warning; null when unknown. */
  attachedCount: number | null
}) => {
  const t = useTranslations('virtualMachines.admin.networks.config')
  const router = useRouter()
  const failure = useFailureText()
  const saved = config.settings
  const [draft, setDraft] = useState(saved)
  const [kind, setKind] = useState<NetworkKind>(() => networkKindOf(saved))
  const [directMode, setDirectMode] = useState<DirectMode>(() =>
    networkKindOf(saved) === 'direct' ? (saved.forward.mode as DirectMode) : 'bridge'
  )
  const stash = useRef<Pick<NetworkSettings, 'ips' | 'dns' | 'domain'> | null>(null)
  const [serverErrors, setServerErrors] = useState<FieldErrors>({})
  const { run, pending: saving } = useAction()
  const local = localErrors(draft, kind)
  const errorText = useErrorText({ ...local, ...serverErrors })
  const changes = changedSections(saved, draft)
  const addressed = kindHasAddresses(kind)

  const update: Update = change => {
    setDraft(current => change(current))
    setServerErrors({})
  }
  const chooseKind = (next: NetworkKind, mode = directMode) => {
    setKind(next)
    setDraft(current => {
      const result = withKind(current, next, mode, stash.current)
      stash.current = result.stash
      return result.settings
    })
    setServerErrors({})
  }
  const discard = () => {
    setDraft(saved)
    setKind(networkKindOf(saved))
    setServerErrors({})
    stash.current = null
  }
  const save = () =>
    run(
      async () => {
        const { live } = unwrapActionResult(
          await updateVirtualMachineNetworkConfigAction(network.hostId, network.uuid, {
            expectedRevision: config.revision,
            settings: draft
          })
        )
        toast({
          title: t(`save.done.${live}`, { name: network.name }),
          variant: live === 'restart' ? 'warning' : 'success'
        })
        router.refresh()
      },
      {
        failed: error => {
          const refusal = error instanceof ActionResultError ? error.failure : undefined
          if (refusal?.fieldErrors) setServerErrors(settingErrors(refusal.fieldErrors))
          const conflict = refusal?.status === 409
          failure.toast(t(conflict ? 'save.conflict' : 'save.failed'), error)
          if (conflict) router.refresh()
        }
      }
    )

  const disabled = saving
  return (
    <>
      <SettingsSections className='pb-24'>
        {config.restartPending ? (
          <NetworkRestartNotice
            network={network}
            attachedCount={attachedCount}
          />
        ) : null}
        <ConnectionSection
          settings={draft}
          kind={kind}
          directMode={directMode}
          disabled={disabled}
          errorText={errorText}
          update={update}
          onKind={next => chooseKind(next)}
          onDirectMode={mode => {
            setDirectMode(mode)
            chooseKind('direct', mode)
          }}
        />
        {kind === 'direct' ? null : (
          <BridgeSection
            settings={draft}
            kind={kind}
            disabled={disabled}
            errorText={errorText}
            update={update}
          />
        )}
        {addressed ? (
          <>
            {draft.ips.map((ip, index) => (
              <IpRange
                key={`${index}-${ip.family}`}
                ip={ip}
                index={index}
                count={draft.ips.length}
                disabled={disabled}
                errorText={errorText}
                update={update}
              />
            ))}
            <div className='flex flex-wrap items-center gap-2 px-1'>
              {errorText('ips') ? (
                <Notice
                  tone='danger'
                  title={errorText('ips')}
                />
              ) : null}
              {(['ipv4', 'ipv6'] as const).map(family => (
                <Button
                  key={family}
                  type='button'
                  variant='outline'
                  size='sm'
                  disabled={disabled}
                  onClick={() => update(next => ({ ...next, ips: [...next.ips, emptyIp(family)] }))}
                >
                  <IconArrowsSplit2 className='size-4' />
                  {t(`addressing.add.${family}`)}
                </Button>
              ))}
            </div>
            <DnsSection
              settings={draft}
              disabled={disabled}
              errorText={errorText}
              update={update}
            />
          </>
        ) : null}
        <LimitsSection
          settings={draft}
          disabled={disabled}
          errorText={errorText}
          update={update}
        />
      </SettingsSections>
      <UnsavedChangesBar
        floating
        changeCount={changes}
        saving={saving}
        saveDisabled={Object.keys(local).length > 0}
        note={network.state === 'active' ? t('save.note') : undefined}
        onSave={() => void save()}
        onDiscard={discard}
      />
      <UnsavedChangesGuard
        dirty={changes > 0}
        onDiscard={discard}
      />
    </>
  )
}

/** Shown instead of the editor when the XML uses something only the XML editor changes. */
export const NetworkConfigXmlOnly = ({ xmlHref }: { xmlHref: Route }) => {
  const t = useTranslations('virtualMachines.admin.networks.config')
  return (
    <Notice
      tone='info'
      title={t('xmlOnly.title')}
      description={t('xmlOnly.description')}
      actions={
        <Button
          asChild
          size='sm'
          variant='secondary'
        >
          <Link href={xmlHref}>
            <IconCode className='size-4' />
            {t('xmlOnly.action')}
          </Link>
        </Button>
      }
    />
  )
}
