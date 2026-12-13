'use client'

import { useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Notice, type NoticeTone } from '@/components/ui/notice'
import { egressGatewayStatePresentation, exitLocationLabel } from '@/shared/model/network/egress-gateway-state'
import { egressComposeSnippet } from '../egress-gateway-setup'
import type { StatusBadgeTone } from '@/components/ui/status-badge'
import type { EgressGateway } from '@/shared/contracts/egress-gateways'

const noticeTone: Record<StatusBadgeTone, NoticeTone> = {
  neutral: 'info',
  info: 'info',
  success: 'success',
  warning: 'warning',
  danger: 'danger'
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className='grid gap-0.5 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-3'>
    <dt className='text-foreground-muted'>{label}</dt>
    <dd className='min-w-0 [overflow-wrap:anywhere]'>{children}</dd>
  </div>
)

/** The setup steps below repeat the rest of a route conflict's reason, so only its first sentence stays. */
const noticeDescription = (gateway: EgressGateway) => {
  if (!gateway.stateReason) return undefined
  if (gateway.problem !== 'route-conflict') return gateway.stateReason
  const end = gateway.stateReason.indexOf('. ')
  return end < 0 ? gateway.stateReason : gateway.stateReason.slice(0, end + 1)
}

/** What to change so Docker attaches the egress network before the VPN tunnel adds its routes. */
const EgressGatewaySetupSteps = ({ gateway }: { gateway: EgressGateway }) => {
  const snippet = egressComposeSnippet(gateway)
  const service = gateway.composeService ?? gateway.containerName
  return (
    <section
      aria-label='Setup steps'
      className='grid gap-3 text-sm'
    >
      <ol className='list-decimal space-y-3 ps-5'>
        <li>
          <p>
            Add network <code className='font-mono text-xs'>{gateway.egressNetworkName}</code> to the{' '}
            <code className='font-mono text-xs'>{service}</code> service in its compose file. Keep the networks the
            service already lists; <code className='font-mono text-xs'>default</code> stands for the project network it
            joins when it lists none.
          </p>
          <div className='relative mt-2 min-w-0'>
            <pre className='scrollbar-thin overflow-x-auto rounded-control bg-surface-band p-3 pe-12 font-mono text-xs leading-5 select-text'>
              {snippet}
            </pre>
            <CopyButton
              value={snippet}
              label='Copy compose snippet'
              iconOnly
              size='icon-sm'
              variant='ghost'
              className='absolute end-1.5 top-1.5'
            />
          </div>
        </li>
        <li>
          Recreate the container, for example with{' '}
          <code className='font-mono text-xs'>docker compose up -d {service}</code>. Rebroid starts the egress adapter
          as soon as the container runs with the network attached.
        </li>
      </ol>
      <p className='text-foreground-muted'>
        Without a compose file: stop the container, wait until this gateway shows Container stopped, then start it
        again. Rebroid attaches the network while the container is stopped. Recreating the container without the compose
        change undoes this.
      </p>
    </section>
  )
}

/** Mounted per gateway: its state, why, what to do next, and where its traffic goes. */
export const EgressGatewayDetailsDialog = ({
  gateway,
  canTest,
  testing,
  onTest,
  onEdit,
  onClosed
}: {
  gateway: EgressGateway
  canTest: boolean
  testing: boolean
  onTest: () => void
  onEdit: () => void
  onClosed: () => void
}) => {
  const [open, setOpen] = useState(true)
  // Edit opens once this dialog has fully closed: two modal dialogs overlapping
  // left the closed one's backdrop blocking the page.
  const editAfterClose = useRef(false)
  const state = egressGatewayStatePresentation(gateway.state)
  const exit = exitLocationLabel(gateway.lastExitIp, gateway.lastExitCountry)
  return (
    <Dialog
      modal
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={next => {
        if (next) return
        onClosed()
        if (editAfterClose.current) onEdit()
      }}
    >
      <DialogContent className='sm:max-w-2xl'>
        <DialogHeader>
          <DialogTitle>{gateway.name}</DialogTitle>
          <DialogDescription>{state.description}</DialogDescription>
        </DialogHeader>
        <div className='grid gap-4'>
          <Notice
            tone={noticeTone[state.tone]}
            title={state.label}
            description={noticeDescription(gateway)}
          />
          {gateway.problem === 'route-conflict' ? <EgressGatewaySetupSteps gateway={gateway} /> : null}
          <dl className='grid gap-2 text-sm'>
            <Fact label='Container'>
              <span className='font-mono text-xs'>{gateway.containerName}</span>
              {gateway.containerId ? (
                <span className='ms-2 font-mono text-xs text-foreground-muted'>{gateway.containerId.slice(0, 12)}</span>
              ) : null}
            </Fact>
            {gateway.composeService ? (
              <Fact label='Compose service'>
                <span className='font-mono text-xs'>{gateway.composeService}</span>
              </Fact>
            ) : null}
            <Fact label='Egress network'>
              <span className='font-mono text-xs'>{gateway.egressNetworkName}</span>
            </Fact>
            <Fact label='Gateway address'>
              {gateway.gatewayIp ? (
                <span className='font-mono text-xs'>{gateway.gatewayIp}</span>
              ) : (
                <span className='text-foreground-muted'>Not assigned yet</span>
              )}
            </Fact>
            <Fact label='Devices'>{gateway.deviceCount}</Fact>
            <Fact label='Last exit IP'>{exit ?? <span className='text-foreground-muted'>Not tested</span>}</Fact>
          </dl>
        </div>
        <DialogFooter>
          <Button
            type='button'
            variant='secondary'
            onClick={() => setOpen(false)}
          >
            Close
          </Button>
          <Button
            type='button'
            variant='outline'
            onClick={() => {
              editAfterClose.current = true
              setOpen(false)
            }}
          >
            Edit…
          </Button>
          <Button
            type='button'
            disabled={!canTest || testing}
            onClick={onTest}
          >
            {testing ? 'Testing…' : 'Test connection'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
