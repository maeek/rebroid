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
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { DetailFieldRow } from '@/shared/ui/detail-fields'
import { ResourceLink } from '@/shared/ui/resource-link'
import { egressComposeSnippet } from '../egress-gateway-setup'
import { egressStatePresentation, exitLocationText } from '../egress-gateway-text'
import type { EgressGatewayTranslator } from '../egress-gateway-translator'
import type { EgressGateway } from '@/shared/contracts/egress-gateways'

/** Overview first; a route conflict adds the setup choice and, for the manual way, the compose change. */
export type EgressGatewayDetailsStep = 'overview' | 'setup' | 'manual'

const Code = ({ children }: { children: ReactNode }) => <code className='font-mono text-xs'>{children}</code>

/** The dialog's content area: the drawer has no padding of its own and scrolls inside. */
const StepBody = ({ children }: { children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

const ContainerName = ({ gateway, canViewContainers }: { gateway: EgressGateway; canViewContainers: boolean }) => {
  if (!canViewContainers || !gateway.containerId) return <Code>{gateway.containerName}</Code>
  return (
    <ResourceLink
      href={containerResourceHref({ hostId: localDockerHostId, id: gateway.containerId })}
      className='font-mono text-xs'
    >
      {gateway.containerName}
    </ResourceLink>
  )
}

const Muted = ({ children }: { children: ReactNode }) => <span className='text-foreground-muted'>{children}</span>

/** The gateway's state first, labelled like every other fact, then where its traffic goes. */
const GatewayFacts = ({ gateway, canViewContainers }: { gateway: EgressGateway; canViewContainers: boolean }) => {
  const t = useTranslations('platformEgressGateways')
  const locale = useLocale()
  const state = egressStatePresentation(t, gateway.state)
  const exit = exitLocationText(gateway.lastExitIp, gateway.lastExitCountry, locale)
  return (
    <dl
      aria-label={t('details.factsLabel')}
      className='grid min-w-0 gap-x-6 gap-y-4 sm:grid-cols-2'
    >
      <DetailFieldRow label={t('details.status')}>
        <DataGridStatus
          tone={state.tone}
          pulse={gateway.state === 'reconnecting'}
        >
          {state.label}
        </DataGridStatus>
      </DetailFieldRow>
      <DetailFieldRow label={t('details.devices')}>{gateway.deviceCount}</DetailFieldRow>
      <DetailFieldRow
        label={t('details.container')}
        copyValue={gateway.containerName}
      >
        <ContainerName
          gateway={gateway}
          canViewContainers={canViewContainers}
        />
      </DetailFieldRow>
      <DetailFieldRow label={t('details.composeService')}>
        {gateway.composeService ? <Code>{gateway.composeService}</Code> : <Muted>{t('details.none')}</Muted>}
      </DetailFieldRow>
      <DetailFieldRow
        label={t('details.egressNetwork')}
        copyValue={gateway.egressNetworkName}
      >
        <Code>{gateway.egressNetworkName}</Code>
      </DetailFieldRow>
      <DetailFieldRow
        label={t('details.gatewayAddress')}
        copyValue={gateway.gatewayIp ?? undefined}
      >
        {gateway.gatewayIp ? <Code>{gateway.gatewayIp}</Code> : <Muted>{t('details.notAssigned')}</Muted>}
      </DetailFieldRow>
      <DetailFieldRow label={t('details.lastExitIp')}>{exit ?? <Muted>{t('details.notTested')}</Muted>}</DetailFieldRow>
      <DetailFieldRow label={t('details.keepAttached')}>
        {gateway.keepAttached ? t('details.on') : t('details.off')}
      </DetailFieldRow>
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
 * Changes to the gateway on the left, quiet, and the check on the right. The dialog closes from its corner button;
 * the drawer has none, so it gets its own Close.
 */
const OverviewActions = ({
  canRepair,
  canTest,
  testing,
  onClose,
  onEdit,
  onRebuild,
  onTest
}: {
  canRepair: boolean
  canTest: boolean
  testing: boolean
  onClose: () => void
  onEdit: () => void
  onRebuild: () => void
  onTest: () => void
}) => {
  const t = useTranslations('platformEgressGateways.actions')
  const drawer = useResponsiveDialogMode() === 'drawer'
  return (
    <DialogFooter className='flex-col-reverse items-stretch sm:flex-row sm:items-center sm:justify-between'>
      <div className='grid grid-cols-2 gap-2 sm:flex'>
        <Button
          type='button'
          variant='ghost'
          onClick={onEdit}
        >
          {t('editGateway')}
        </Button>
        <Button
          type='button'
          variant='ghost'
          disabled={!canRepair}
          onClick={onRebuild}
        >
          {t('rebuildGateway')}
        </Button>
      </div>
      <Button
        type='button'
        disabled={!canTest || testing}
        onClick={onTest}
      >
        {testing ? t('testing') : t('testConnection')}
      </Button>
      {drawer ? (
        <Button
          type='button'
          variant='secondary'
          className='order-first'
          onClick={onClose}
        >
          {t('close')}
        </Button>
      ) : null}
    </DialogFooter>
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
            <ResponsiveDialogTitle className='min-w-0 pe-8 [overflow-wrap:anywhere]'>
              {gateway.name}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{stepDescription(t, gateway, shown)}</ResponsiveDialogDescription>
          </DialogHeader>

          {shown === 'overview' ? (
            <>
              {gateway.stateReason || needsSetup ? (
                <Notice
                  tone={noticeToneFor(state.tone)}
                  title={needsSetup ? t('details.setupRequired') : undefined}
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

          {shown === 'overview' ? (
            <OverviewActions
              canRepair={canRepair}
              canTest={canTest}
              testing={testing}
              onClose={() => setOpen(false)}
              onEdit={() => closeThen(onEdit)}
              onRebuild={() => closeThen(onRebuild)}
              onTest={onTest}
            />
          ) : (
            <DialogFooter>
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
            </DialogFooter>
          )}
        </StepBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
