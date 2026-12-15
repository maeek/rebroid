'use client'

import { useId, useRef, useState, type ReactNode } from 'react'
import { IconChevronRight } from '@tabler/icons-react'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DialogFooter, DialogHeader } from '@/components/ui/dialog'
import { Notice, noticeToneFor } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { egressComposeSnippet } from '../egress-gateway-setup'
import { egressStatePresentation, exitLocationText } from '../egress-gateway-text'
import type { EgressGatewayTranslator } from '../egress-gateway-translator'
import type { EgressGateway } from '@/shared/contracts/egress-gateways'

/** Overview first; a route conflict adds the setup choice and, for the manual way, the compose change. */
export type EgressGatewayDetailsStep = 'overview' | 'setup' | 'manual'

const Code = ({ children }: { children: ReactNode }) => <code className='font-mono text-xs'>{children}</code>

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className='grid min-w-0 content-start gap-0.5'>
    <dt className='text-xs text-foreground-muted'>{label}</dt>
    <dd className='min-w-0 text-sm [overflow-wrap:anywhere]'>{children}</dd>
  </div>
)

/** The dialog's content area: the drawer has no padding of its own and scrolls inside. */
const StepBody = ({ children }: { children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

const ContainerName = ({ gateway, canViewContainers }: { gateway: EgressGateway; canViewContainers: boolean }) => {
  if (!canViewContainers || !gateway.containerId) return <Code>{gateway.containerName}</Code>
  return (
    <ResourceLink
      href={`/runtime/containers/${encodeURIComponent(gateway.containerId)}`}
      className='font-mono text-xs'
    >
      {gateway.containerName}
    </ResourceLink>
  )
}

const GatewayFacts = ({ gateway, canViewContainers }: { gateway: EgressGateway; canViewContainers: boolean }) => {
  const t = useTranslations('platformEgressGateways.details')
  const locale = useLocale()
  const exit = exitLocationText(gateway.lastExitIp, gateway.lastExitCountry, locale)
  return (
    <dl
      aria-label={t('factsLabel')}
      className='grid grid-cols-1 gap-x-6 gap-y-3 rounded-control border border-surface-border/60 p-3 sm:grid-cols-2'
    >
      <Fact label={t('container')}>
        <ContainerName
          gateway={gateway}
          canViewContainers={canViewContainers}
        />
      </Fact>
      <Fact label={t('composeService')}>
        {gateway.composeService ? (
          <Code>{gateway.composeService}</Code>
        ) : (
          <span className='text-foreground-muted'>{t('none')}</span>
        )}
      </Fact>
      <Fact label={t('egressNetwork')}>
        <Code>{gateway.egressNetworkName}</Code>
      </Fact>
      <Fact label={t('gatewayAddress')}>
        {gateway.gatewayIp ? (
          <Code>{gateway.gatewayIp}</Code>
        ) : (
          <span className='text-foreground-muted'>{t('notAssigned')}</span>
        )}
      </Fact>
      <Fact label={t('lastExitIp')}>{exit ?? <span className='text-foreground-muted'>{t('notTested')}</span>}</Fact>
      <Fact label={t('devices')}>{gateway.deviceCount}</Fact>
      <Fact label={t('keepAttached')}>{gateway.keepAttached ? t('on') : t('off')}</Fact>
    </dl>
  )
}

/** One way to finish setup, as a large button that goes straight to it. */
const SetupChoice = ({
  title,
  description,
  disabled = false,
  onSelect
}: {
  title: string
  description: string
  disabled?: boolean
  onSelect: () => void
}) => {
  const id = useId()
  return (
    <button
      type='button'
      disabled={disabled}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      onClick={onSelect}
      className={cn(
        focusRingClassName,
        'flex w-full min-w-0 items-center gap-3 rounded-control border border-control-border/45 bg-control/40 p-3 text-left touch-manipulation transition-colors',
        'enabled:hover:border-primary/50 enabled:hover:bg-control/70 disabled:cursor-not-allowed disabled:opacity-60'
      )}
    >
      <span className='grid min-w-0 flex-1 gap-0.5'>
        <span
          id={`${id}-title`}
          className='text-sm font-medium touch:text-base/6'
        >
          {title}
        </span>
        <span
          id={`${id}-description`}
          className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'
        >
          {description}
        </span>
      </span>
      <IconChevronRight
        aria-hidden
        className='size-4 shrink-0 text-foreground-muted'
      />
    </button>
  )
}

/** The compose change that attaches the network when the VPN container is created, with a snippet to copy. */
const ManualSetup = ({ gateway }: { gateway: EgressGateway }) => {
  const t = useTranslations('platformEgressGateways.details')
  const snippet = egressComposeSnippet(gateway)
  const service = gateway.composeService ?? gateway.containerName
  return (
    <ol
      aria-label={t('manualLabel')}
      className='grid list-decimal gap-3 ps-5 text-sm marker:text-foreground-muted'
    >
      <li className='grid min-w-0 gap-2'>
        <span>
          {t.rich('manualAddNetwork', {
            network: gateway.egressNetworkName,
            service,
            code: chunks => <Code>{chunks}</Code>
          })}
        </span>
        <div className='relative min-w-0'>
          <pre className='scrollbar-thin overflow-x-auto rounded-control bg-surface-band p-3 pe-12 font-mono text-xs leading-5 select-text'>
            {snippet}
          </pre>
          <CopyButton
            value={snippet}
            label={t('copySnippet')}
            iconOnly
            size='icon-sm'
            variant='ghost'
            className='absolute end-1.5 top-1.5'
          />
        </div>
      </li>
      <li>{t.rich('manualRecreate', { service, code: chunks => <Code>{chunks}</Code> })}</li>
    </ol>
  )
}

/**
 * The state's reason in full. A route conflict's reason says to use Attach for me, so while Rebroid cannot attach,
 * it says to attach manually instead.
 */
const reasonText = (t: EgressGatewayTranslator, gateway: EgressGateway, canRepair: boolean) => {
  if (gateway.problem === 'route-conflict' && !canRepair)
    return t('details.reasonAttachManually', { network: gateway.egressNetworkName, container: gateway.containerName })
  return gateway.stateReason ?? undefined
}

const stepDescription = (t: EgressGatewayTranslator, gateway: EgressGateway, step: EgressGatewayDetailsStep) => {
  if (step === 'setup') return t('details.setupStep', { network: gateway.egressNetworkName })
  if (step === 'manual') return t('details.manualStep')
  return egressStatePresentation(t, gateway.state).description
}

/**
 * Mounted per gateway: its state, why, and where its traffic goes. A gateway waiting on setup gets a Complete setup
 * step inside the dialog: Attach for me, or attach manually with the compose change.
 */
export const EgressGatewayDetailsDialog = ({
  gateway,
  canTest,
  canRepair,
  canViewContainers = false,
  initialStep = 'overview',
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
  /** Whether the viewer may open runtime containers, so the container name links to it. */
  canViewContainers?: boolean
  /** `setup` opens straight on the setup choice, for a gateway waiting on its VPN container. */
  initialStep?: Exclude<EgressGatewayDetailsStep, 'manual'>
  testing: boolean
  onTest: () => void
  onEdit: () => void
  onAttach: () => void
  onRebuild: () => void
  onClosed: () => void
}) => {
  const t = useTranslations('platformEgressGateways')
  const [open, setOpen] = useState(true)
  const needsSetup = gateway.problem === 'route-conflict'
  const [step, setStep] = useState<EgressGatewayDetailsStep>(needsSetup ? initialStep : 'overview')
  // The next dialog opens once this one has fully closed: two modal dialogs overlapping
  // left the closed one's backdrop blocking the page.
  const afterClose = useRef<(() => void) | null>(null)
  const closeThen = (next: () => void) => {
    afterClose.current = next
    setOpen(false)
  }
  // A gateway fixed while the dialog is open has no setup left to show.
  const shown = needsSetup ? step : 'overview'
  const state = egressStatePresentation(t, gateway.state)

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={next => {
        if (next) return
        onClosed()
        afterClose.current?.()
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-2xl'
        drawerClassName='max-h-[88dvh]'
      >
        <StepBody>
          <DialogHeader>
            <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pe-8'>
              <ResponsiveDialogTitle className='min-w-0 truncate'>{gateway.name}</ResponsiveDialogTitle>
              <DataGridStatus
                tone={state.tone}
                pulse={gateway.state === 'reconnecting'}
                className='text-xs'
              >
                {state.label}
              </DataGridStatus>
            </div>
            <ResponsiveDialogDescription>{stepDescription(t, gateway, shown)}</ResponsiveDialogDescription>
          </DialogHeader>

          {shown === 'overview' ? (
            <>
              {gateway.stateReason || needsSetup ? (
                <Notice
                  tone={noticeToneFor(state.tone)}
                  title={needsSetup ? t('details.setupRequired') : state.label}
                  description={reasonText(t, gateway, canRepair)}
                  actions={
                    needsSetup ? (
                      <Button
                        type='button'
                        size='sm'
                        onClick={() => setStep('setup')}
                      >
                        {t('actions.completeSetup')}
                      </Button>
                    ) : undefined
                  }
                />
              ) : null}
              <GatewayFacts
                gateway={gateway}
                canViewContainers={canViewContainers}
              />
            </>
          ) : null}

          {shown === 'setup' ? (
            <section
              aria-label={t('details.setupChoices')}
              className='grid gap-2'
            >
              <SetupChoice
                title={t('actions.attachForMe')}
                description={canRepair ? t('details.attachForMeDescription') : t('details.attachUnavailable')}
                disabled={!canRepair}
                onSelect={() => closeThen(onAttach)}
              />
              <SetupChoice
                title={t('details.attachManually')}
                description={t('details.attachManuallyDescription')}
                onSelect={() => setStep('manual')}
              />
            </section>
          ) : null}

          {shown === 'manual' ? <ManualSetup gateway={gateway} /> : null}

          <DialogFooter>
            {shown === 'overview' ? (
              <>
                <Button
                  type='button'
                  variant='secondary'
                  onClick={() => setOpen(false)}
                >
                  {t('actions.close')}
                </Button>
                <Button
                  type='button'
                  variant='outline'
                  onClick={() => closeThen(onEdit)}
                >
                  {t('actions.editGateway')}
                </Button>
                <Button
                  type='button'
                  variant='outline'
                  disabled={!canRepair}
                  onClick={() => closeThen(onRebuild)}
                >
                  {t('actions.rebuildGateway')}
                </Button>
                <Button
                  type='button'
                  disabled={!canTest || testing}
                  onClick={onTest}
                >
                  {testing ? t('actions.testing') : t('actions.testConnection')}
                </Button>
              </>
            ) : (
              <>
                <Button
                  type='button'
                  variant='secondary'
                  onClick={() => setStep(shown === 'manual' ? 'setup' : 'overview')}
                >
                  {t('actions.back')}
                </Button>
                {shown === 'manual' ? (
                  <Button
                    type='button'
                    onClick={() => setOpen(false)}
                  >
                    {t('actions.done')}
                  </Button>
                ) : null}
              </>
            )}
          </DialogFooter>
        </StepBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
