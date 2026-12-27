'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { updateVirtualMachineNetworkConfigAction } from '@/server/orchestrator/virtual-machines/actions/network-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { XmlEditor } from '@/shared/ui/xml-editor'
import { xmlWellFormed } from '../../machine/devices/xml-well-formed'
import { NetworkRestartNotice } from './network-restart-notice'
import type { VirtualMachineNetwork, VirtualMachineNetworkConfig } from '@/shared/contracts/virtual-machines'

type Shown = 'stored' | 'running'

/**
 * A network's stored XML, editable, saved against the revision it was read at. While the running network differs
 * from the stored one, its running XML can be shown beside it, read-only.
 */
export const NetworkXmlEditor = ({
  network,
  config,
  runningXml,
  attachedCount
}: {
  network: VirtualMachineNetwork
  config: VirtualMachineNetworkConfig
  /** The running network's XML; null when the network is not running or it could not be read. */
  runningXml: string | null
  attachedCount: number | null
}) => {
  const t = useTranslations('virtualMachines.admin.networks.config.xml')
  const router = useRouter()
  const failure = useFailureText()
  const [text, setText] = useState(config.xml)
  const [shown, setShown] = useState<Shown>('stored')
  const { run, pending: saving } = useAction()
  const [refused, setRefused] = useState<string | null>(null)
  const edited = text !== config.xml
  const wellFormed = xmlWellFormed(text)
  const running = runningXml !== null && config.restartPending

  const save = () =>
    run(
      async () => {
        const { live } = unwrapActionResult(
          await updateVirtualMachineNetworkConfigAction(network.hostId, network.uuid, {
            expectedRevision: config.revision,
            xml: text
          })
        )
        setRefused(null)
        toast({
          title: t(`done.${live}`, { name: network.name }),
          variant: live === 'restart' ? 'warning' : 'success'
        })
        router.refresh()
      },
      {
        failed: error => {
          const refusal = error instanceof ActionResultError ? error.failure : undefined
          const code = refusal?.fieldErrors?.xml?.[0]
          if (code === 'not_allowed') setRefused(t('identity'))
          else setRefused(code ? t('invalid') : null)
          const conflict = refusal?.status === 409
          failure.toast(t(conflict ? 'conflict' : 'failed'), error)
          if (conflict) router.refresh()
        }
      }
    )

  return (
    <div className='grid gap-4 pb-24'>
      {config.restartPending ? (
        <NetworkRestartNotice
          network={network}
          attachedCount={attachedCount}
        />
      ) : null}
      <div className='flex flex-wrap items-end justify-between gap-3 px-1'>
        <div className='grid gap-1'>
          <h2 className='text-sm font-medium'>{t(shown === 'running' ? 'runningTitle' : 'title')}</h2>
          <p className='text-xs text-foreground-muted'>{t(shown === 'running' ? 'runningHint' : 'hint')}</p>
        </div>
        {running ? (
          <SegmentedControl
            size='sm'
            aria-label={t('show')}
            value={shown}
            options={[
              { value: 'stored', label: t('stored') },
              { value: 'running', label: t('running') }
            ]}
            onValueChange={setShown}
          />
        ) : null}
      </div>
      {shown === 'running' && runningXml !== null ? (
        <XmlEditor
          value={runningXml}
          label={t('runningTitle')}
        />
      ) : (
        <XmlEditor
          value={text}
          label={t('title')}
          onChange={saving ? undefined : setText}
        />
      )}
      {edited && !wellFormed ? (
        <p
          role='alert'
          className='px-1 text-sm text-danger'
        >
          {t('notWellFormed')}
        </p>
      ) : null}
      {refused ? (
        <p
          role='alert'
          className='px-1 text-sm text-danger'
        >
          {refused}
        </p>
      ) : null}
      <UnsavedChangesBar
        floating
        changeCount={edited ? 1 : 0}
        saving={saving}
        saveDisabled={!wellFormed}
        note={network.state === 'active' ? t('note') : undefined}
        onSave={() => void save()}
        onDiscard={() => {
          setText(config.xml)
          setRefused(null)
        }}
      />
      <UnsavedChangesGuard
        dirty={edited}
        onDiscard={() => setText(config.xml)}
      />
    </div>
  )
}
