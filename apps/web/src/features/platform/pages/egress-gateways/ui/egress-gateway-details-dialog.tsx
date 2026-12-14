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
import { Disclosure, DisclosureSummary, disclosureContentClassName } from '@/components/ui/disclosure'
import { Notice, type NoticeTone } from '@/components/ui/notice'
import { cn } from '@/lib/utils'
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

/** Attach for me first; the compose change stays as the declarative alternative. */
const EgressGatewaySetupSteps = ({ gateway, onAttach }: { gateway: EgressGateway; onAttach: () => void }) => {
  const snippet = egressComposeSnippet(gateway)
  const service = gateway.composeService ?? gateway.containerName
  return (
    <section
      aria-label='Setup steps'
      className='grid gap-3 text-sm'
    >
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <p className='min-w-0 flex-1 basis-64'>
          Rebroid can attach the network for you. It adjusts the tunnel&apos;s routes for a moment and restarts nothing.
        </p>
        <Button
          type='button'
          size='sm'
          onClick={onAttach}
        >
          Attach for me…
        </Button>
      </div>
      <Disclosure className='rounded-control border border-surface-border/60'>
        <DisclosureSummary className='px-3 py-2 font-medium'>Or declare it in your compose file</DisclosureSummary>
        <div className={cn(disclosureContentClassName, 'grid gap-3 px-3 pb-3')}>
          <p>
            Add network <code className='font-mono text-xs'>{gateway.egressNetworkName}</code> to the{' '}
            <code className='font-mono text-xs'>{service}</code> service and keep the networks it already lists, then
            recreate it, for example with <code className='font-mono text-xs'>docker compose up -d {service}</code>.
            Containers that use <code className='font-mono text-xs'>network_mode: service:{service}</code> are recreated
            with it.
          </p>
          <div className='relative min-w-0'>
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
        </div>
      </Disclosure>
    </section>
  )
}

/** Mounted per gateway: its state, why, what to do next, and where its traffic goes. */
export const EgressGatewayDetailsDialog = ({
  gateway,
  canTest,
  canRepair,
  testing,
  onTest,
  onEdit,
  onAttach,
  onRebuild,
  onClosed
}: {
  gateway: EgressGateway
  canTest: boolean
  /** Whether Rebroid can attach or rebuild now; the host must be able to route egress traffic. */
  canRepair: boolean
  testing: boolean
  onTest: () => void
  onEdit: () => void
  onAttach: () => void
  onRebuild: () => void
  onClosed: () => void
}) => {
  const [open, setOpen] = useState(true)
  // The next dialog opens once this one has fully closed: two modal dialogs overlapping
  // left the closed one's backdrop blocking the page.
  const afterClose = useRef<(() => void) | null>(null)
  const closeThen = (next: () => void) => {
    afterClose.current = next
    setOpen(false)
  }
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
        afterClose.current?.()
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
          {gateway.problem === 'route-conflict' && canRepair ? (
            <EgressGatewaySetupSteps
              gateway={gateway}
              onAttach={() => closeThen(onAttach)}
            />
          ) : null}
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
            <Fact label='Keep attached'>{gateway.keepAttached ? 'On' : 'Off'}</Fact>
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
            disabled={!canRepair}
            onClick={() => closeThen(onRebuild)}
          >
            Rebuild…
          </Button>
          <Button
            type='button'
            variant='outline'
            onClick={() => closeThen(onEdit)}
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
