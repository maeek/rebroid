'use client'

import { IconAlertTriangle, IconCircleCheck, IconClockHour4, IconInfoCircle } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Meter, usageTone } from '@/components/ui/meter'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { useFailureText } from '@/hooks/use-failure-text'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { useMachineHealth } from '../use-machine-insights'
import { GuestAgentSection } from './guest-agent-section'
import {
  healthFindings,
  hostDiskShare,
  usableMemoryShare,
  type HealthFinding,
  type HealthTone
} from './health-findings'
import type { VirtualMachineHealth, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

const findingIcons: Record<HealthTone, typeof IconInfoCircle> = {
  danger: IconAlertTriangle,
  warning: IconAlertTriangle,
  info: IconInfoCircle,
  success: IconCircleCheck
}

const findingClassName: Record<HealthTone, string> = {
  danger: 'text-danger',
  warning: 'text-warning',
  info: 'text-info',
  success: 'text-success'
}

const Findings = ({ findings }: { findings: readonly HealthFinding[] }) => {
  const t = useTranslations('virtualMachines.machine.health.findings')
  return (
    <ul className='grid gap-3'>
      {findings.map(finding => {
        const Icon = finding.kind === 'pending' ? IconClockHour4 : findingIcons[finding.tone]
        return (
          <li
            key={finding.id}
            className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5'
          >
            <Icon
              aria-hidden
              className={cn('mt-0.5 size-5', findingClassName[finding.tone])}
            />
            <p className='font-medium'>{t(`${finding.kind}.title` as never, finding.values as never)}</p>
            <p className='col-start-2 text-sm text-foreground-muted'>
              {t(`${finding.kind}.description` as never, finding.values as never)}
            </p>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * A disk's size as the guest sees it, and the space its image takes on the host. A copy-on-write image can take more
 * than the disk's size once it holds internal snapshots or metadata, so the host's share is only drawn as a meter
 * while it fits within the disk.
 */
const Disks = ({ disks }: { disks: VirtualMachineHealth['disks'] }) => {
  const t = useTranslations('virtualMachines.machine.health.disks')
  const { bytes } = useFormatters()
  const size = (value: number) => bytes(value, { precision: 'compact' })
  if (disks.length === 0) return <p className='text-sm text-foreground-muted'>{t('empty')}</p>
  return (
    <ul className='grid gap-4'>
      {disks.map(disk => {
        const share = hostDiskShare(disk.allocationBytes, disk.capacityBytes)
        const overgrown =
          disk.allocationBytes !== null && disk.capacityBytes !== null && disk.allocationBytes > disk.capacityBytes
        const hostBytes = disk.physicalBytes ?? disk.allocationBytes
        return (
          <li
            key={disk.target}
            className='grid gap-2'
          >
            <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
              <span className='font-mono text-sm font-medium'>{disk.target}</span>
              <span className='text-xs text-foreground-muted'>{disk.device}</span>
              {disk.error === 'none' ? null : (
                <Badge variant='danger'>{t(disk.error === 'no-space' ? 'noSpace' : 'ioError')}</Badge>
              )}
              <span className='ms-auto text-sm tabular-nums'>
                {disk.capacityBytes === null ? t('unknown') : t('capacity', { capacity: size(disk.capacityBytes) })}
              </span>
            </div>
            {share !== null && disk.allocationBytes !== null ? (
              <Meter
                value={share}
                label={t('meter', { disk: disk.target })}
                valueText={t('allocated', { allocated: size(disk.allocationBytes) })}
              />
            ) : null}
            {hostBytes === null ? null : (
              <p className='text-xs text-foreground-muted tabular-nums'>
                {t('onHost', { size: size(hostBytes) })}
                {overgrown ? ` · ${t('overgrown')}` : null}
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}

const Memory = ({ memory }: { memory: VirtualMachineHealth['memory'] }) => {
  const t = useTranslations('virtualMachines.machine.health.memory')
  const { bytes } = useFormatters()
  if (!memory) return <p className='text-sm text-foreground-muted'>{t('stopped')}</p>
  const size = (value: number | null) => (value === null ? null : bytes(value, { precision: 'compact' }))
  const usable = usableMemoryShare(memory)
  const fields: DetailField[] = [
    { label: t('actual'), value: size(memory.actualBytes) },
    { label: t('available'), value: size(memory.availableBytes) },
    { label: t('usable'), value: size(memory.usableBytes) },
    { label: t('unused'), value: size(memory.unusedBytes) },
    { label: t('diskCaches'), value: size(memory.diskCachesBytes) },
    { label: t('resident'), value: size(memory.residentBytes) },
    { label: t('swapIn'), value: size(memory.swapInBytes) },
    { label: t('swapOut'), value: size(memory.swapOutBytes) },
    { label: t('majorFaults'), value: memory.majorFaults === null ? null : String(memory.majorFaults) }
  ]
  const reported = fields.filter(field => field.value !== null)
  return (
    <div className='grid gap-4'>
      {usable !== null && memory.availableBytes !== null && memory.usableBytes !== null ? (
        <div className='grid gap-2'>
          <div className='flex flex-wrap items-baseline justify-between gap-x-3 text-sm'>
            <span className='text-foreground-muted'>{t('inUse')}</span>
            <span className='tabular-nums'>
              {t('ofTotal', {
                used: size(memory.availableBytes - memory.usableBytes) ?? '',
                total: size(memory.availableBytes) ?? ''
              })}
            </span>
          </div>
          <Meter
            value={1 - usable}
            tone={usageTone(1 - usable)}
            label={t('inUse')}
            valueText={t('ofTotal', {
              used: size(memory.availableBytes - memory.usableBytes) ?? '',
              total: size(memory.availableBytes) ?? ''
            })}
          />
        </div>
      ) : null}
      {reported.length > 0 ? (
        <DetailFields
          compact
          fields={reported}
        />
      ) : (
        <p className='text-sm text-foreground-muted'>{t('notReported')}</p>
      )}
    </div>
  )
}

const Messages = ({ messages }: { messages: VirtualMachineHealth['messages'] }) => {
  const t = useTranslations('virtualMachines.machine.health.messages')
  return (
    <ul className='grid gap-2'>
      {messages.map(message => (
        <li
          key={`${message.kind}:${message.text}`}
          className='grid gap-1 rounded-control bg-surface-band/60 px-3 py-2'
        >
          <Badge
            variant={message.kind === 'deprecation' ? 'neutral' : 'warning'}
            className='w-fit'
          >
            {t(`kind.${message.kind}`)}
          </Badge>
          <p className='font-mono text-xs break-words whitespace-pre-wrap'>{message.text}</p>
        </li>
      ))}
    </ul>
  )
}

/** What needs attention, and the disks and memory; drawn as skeletons until the health is read. */
const HealthPanels = ({ findings, health }: { findings?: readonly HealthFinding[]; health?: VirtualMachineHealth }) => {
  const t = useTranslations('virtualMachines.machine.health')
  return (
    <>
      <Section
        surface='panel'
        title={t('title')}
        description={t('description')}
      >
        {findings ? (
          <Findings findings={findings} />
        ) : (
          <Skeleton
            aria-hidden='true'
            className='h-16'
          />
        )}
      </Section>
      <div className='grid gap-6 lg:grid-cols-2'>
        <Section
          surface='panel'
          title={t('disks.title')}
          description={t('disks.description')}
        >
          {health ? <Disks disks={health.disks} /> : <Skeleton className='h-24' />}
        </Section>
        <Section
          surface='panel'
          title={t('memory.title')}
          description={t('memory.description')}
        >
          {health ? <Memory memory={health.memory} /> : <Skeleton className='h-24' />}
        </Section>
      </div>
    </>
  )
}

/** The health section before the machine is known. It reads nothing. */
export const MachineHealthLoading = () => <HealthPanels />

/**
 * The machine's health: what needs attention, its disks and memory as the hypervisor reports them, what the guest
 * agent says on request, and the hypervisor's own warnings.
 */
export const MachineHealthSection = ({
  machine
}: {
  machine: Pick<VirtualMachineSummary, 'hostId' | 'uuid' | 'state' | 'stateReason'>
}) => {
  const t = useTranslations('virtualMachines.machine.health')
  const failureText = useFailureText()
  const query = useMachineHealth(machine.hostId, machine.uuid)
  const health = query.data

  if (query.isError && !health) {
    return (
      <Notice
        tone='danger'
        title={t('loadFailed')}
        description={failureText.message(query.error)}
        retry={{ onRetry: () => void query.refetch(), pending: query.isFetching }}
      />
    )
  }

  const running = health?.running ?? machine.state === 'running'
  return (
    <>
      <HealthPanels
        findings={health && healthFindings(machine, health)}
        health={health}
      />
      <GuestAgentSection
        hostId={machine.hostId}
        uuid={machine.uuid}
        running={running}
      />
      {health && health.messages.length > 0 ? (
        <Section
          surface='panel'
          title={t('messages.title')}
          description={t('messages.description')}
        >
          <Messages messages={health.messages} />
        </Section>
      ) : null}
    </>
  )
}
