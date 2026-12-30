'use client'

import { useState } from 'react'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FormField } from '@/components/ui/form-field'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Notice } from '@/components/ui/notice'
import { toast } from '@/hooks/use-toast'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'
import { connectionAccess } from './connection-access'
import { ConnectionActionsMenu } from './connection-actions-menu'
import { ConnectionButton } from './connection-button'
import { connectionCopy } from './connection-copy'
import { ConnectionEndpointForm } from './connection-endpoint-form'
import { ConnectionSetupStage } from './connection-setup-art'
import styles from './connection-setup.module.css'
import { ApprovalFingerprint, OtherVerificationMethods, PhoneCodeForm } from './connection-verification'
import { DeviceDisconnectButton } from './device-disconnect'
import { RememberDeviceDialog } from './remember-device-dialog'
import { useDeviceConnection } from './use-device-connection'
import type { ExternalDevice } from '@/shared/contracts/external-device'

// Whether the remember dialog is offered for an attachment. The device page remounts this section per attachment when it
// refreshes after verification, so the offer lives in the query cache rather than in the section.
const rememberOfferKey = (attachmentId: string | null | undefined) =>
  ['external-device-remember-offer', attachmentId ?? null] as const

const useRememberOffer = (attachmentId: string | null | undefined) => {
  const queryClient = useQueryClient()
  const { data: offered = false } = useQuery<boolean>({
    queryKey: rememberOfferKey(attachmentId),
    queryFn: skipToken,
    staleTime: Infinity,
    // A replacement section picks the offer up within this window; an abandoned one expires.
    gcTime: 60_000
  })
  const offer = (open: boolean, offeredAttachmentId = attachmentId) => {
    if (offeredAttachmentId) queryClient.setQueryData(rememberOfferKey(offeredAttachmentId), open)
  }
  return [offered, offer] as const
}

export function ExternalDeviceConnection({
  device,
  enabled,
  canEnroll,
  canConnect,
  rememberDevices = false,
  ownedByCurrentUser,
  viewerAttachmentId,
  onChange,
  onForget
}: {
  device: ExternalDevice
  enabled: boolean
  canEnroll: boolean
  canConnect: boolean
  rememberDevices?: boolean
  ownedByCurrentUser: boolean
  viewerAttachmentId?: string | null
  onChange: (device: ExternalDevice) => void
  onForget: () => void
}) {
  const t = useTranslations('applications.externalDevices')
  const tc = useTranslations('applications.externalDevices.connection')
  const tCopy = useTranslations('applications.externalDevices.copy')
  const [newEndpoint, setNewEndpoint] = useState<string>()
  const [forgetting, setForgetting] = useState(false)
  const { state, attachmentId, failure: connectionFailure } = device.connection
  const [offerRemember, setOfferRemember] = useRememberOffer(attachmentId)
  const path = `${externalDeviceBffPath}/${encodeURIComponent(device.id)}`
  const access = connectionAccess(device, { enabled, canEnroll, canConnect, rememberDevices, ownedByCurrentUser })
  const { ready, disconnected, canOpen, canRemember, canAllowWorkflows } = access
  const connection = useDeviceConnection({
    device,
    path,
    sendsCode: access.verifiesByCode,
    onChange,
    onVerified: verified => {
      if (canRemember && !verified.remembered) setOfferRemember(true, verified.connection.attachmentId)
    },
    onForget
  })
  const { pending, failure, verification, send } = connection
  const connectFailed =
    disconnected && (state === 'offline' || Boolean(connectionFailure) || failure?.action === 'connect')
  const { title, help, recovery } = connectionCopy(tCopy, {
    device,
    canEnroll,
    canOpen,
    ownedByCurrentUser,
    editingEndpoint: newEndpoint !== undefined
  })

  const actionsMenu = (
    <ConnectionActionsMenu
      device={device}
      access={access}
      connection={connection}
      onRemember={() => setOfferRemember(true)}
      onForget={() => setForgetting(true)}
    />
  )
  const connectionError = !forgetting && !pending && (failure?.message || (enabled && connectFailed)) && (
    <Notice
      tone='danger'
      live='assertive'
      title={tc('connectFailedTitle')}
      description={failure?.message ?? recovery}
      requestId={failure?.requestId}
    />
  )
  const workflowConnect =
    canAllowWorkflows && device.remembered ? (
      <FormField
        layout='horizontal'
        surface='band'
        label={t('workflowConnect.label')}
        description={t('workflowConnect.description')}
      >
        <MutationSwitch
          feedback='before'
          checked={device.unattendedConnect}
          pending={pending === 'unattended-connect'}
          disabled={Boolean(pending)}
          onCheckedChange={() => void send({ action: 'unattended-connect', enabled: !device.unattendedConnect })}
        />
      </FormField>
    ) : null

  return (
    <section
      aria-label={t('setup.label')}
      className={styles.setup}
    >
      {ready ? (
        <div className='grid gap-3'>
          <Notice
            tone={enabled ? 'success' : 'warning'}
            title={enabled ? title : tc('unavailableTitle')}
            description={enabled ? help : undefined}
            actions={
              <>
                {enabled && canOpen && attachmentId && attachmentId !== viewerAttachmentId ? (
                  <Button asChild>
                    <Link
                      prefetch={false}
                      href={externalDeviceViewerHref(device.id, attachmentId)}
                    >
                      {tc('openLiveScreen')}
                    </Link>
                  </Button>
                ) : null}
                {access.canCheck && (
                  <ConnectionButton
                    connection={connection}
                    request={{ action: 'refresh' }}
                  >
                    {tc('checkConnection')}
                  </ConnectionButton>
                )}
                <DeviceDisconnectButton
                  disabled={Boolean(pending)}
                  fallback={
                    <ConnectionButton
                      connection={connection}
                      request={{ action: 'disconnect' }}
                    >
                      {tc('disconnect')}
                    </ConnectionButton>
                  }
                />
                {actionsMenu}
              </>
            }
          />
          {connectionError}
          {workflowConnect}
        </div>
      ) : (
        <ConnectionSetupStage step={access.verifying ? 2 : 1}>
          <div>
            <div className='flex items-start justify-between gap-3'>
              <h2
                className={styles.title}
                aria-live='polite'
              >
                {title}
              </h2>
              {actionsMenu}
            </div>
            {(!connectFailed || !canOpen || !enabled || newEndpoint !== undefined) && (
              <p className={styles.help}>{enabled ? help : tc('unavailable')}</p>
            )}
          </div>
          {connectionError}
          {access.verifiesByCode ? <PhoneCodeForm connection={connection} /> : null}
          {disconnected ? workflowConnect : null}
          {enabled && canOpen && disconnected && (
            <ConnectionEndpointForm
              connection={connection}
              newEndpoint={newEndpoint}
              onNewEndpointChange={setNewEndpoint}
              canChangeEndpoint={device.transport === 'tcp' && canEnroll}
              retries={connectFailed}
            />
          )}
          <div className={styles.actions}>
            {access.verifiesByUsb ? (
              <ConnectionButton
                connection={connection}
                request={{ action: 'verify', proof: 'physical' }}
                primary
              >
                {tc('verifyUsb')}
              </ConnectionButton>
            ) : null}
            {access.awaitsApproval && device.connection.attemptId && !verification?.fingerprint ? (
              <ConnectionButton
                connection={connection}
                request={{ action: 'instructions' }}
              >
                {tc('showVerificationDetails')}
              </ConnectionButton>
            ) : null}
            {access.checksNext ? (
              <ConnectionButton
                connection={connection}
                request={{ action: 'refresh' }}
                primary
              >
                {tc('checkConnection')}
              </ConnectionButton>
            ) : null}
          </div>
          {access.awaitsApproval && verification?.fingerprint ? (
            <ApprovalFingerprint fingerprint={verification.fingerprint} />
          ) : null}
          {access.verifiesByCode ? <OtherVerificationMethods connection={connection} /> : null}
        </ConnectionSetupStage>
      )}
      {canRemember ? (
        <RememberDeviceDialog
          device={device}
          path={path}
          open={offerRemember && ready && !device.remembered}
          canAllowWorkflows={canAllowWorkflows}
          onOpenChange={open => setOfferRemember(open)}
          onRemembered={changed => {
            if (!changed.remembered)
              toast({
                title: tc('notRememberedTitle'),
                description: tc('notRememberedDescription'),
                variant: 'warning'
              })
            onChange(changed)
          }}
        />
      ) : null}
      <ConfirmMutationDialog
        title={tc('forget.title')}
        description={
          <RunAwareDescription machines={[{ kind: 'external', id: device.id }]}>
            {tc('forget.description', { name: device.name })}
          </RunAwareDescription>
        }
        confirmLabel={tc('forget.confirm')}
        open={forgetting}
        onOpenChange={open => {
          setForgetting(open)
          connection.clearFailure()
        }}
        pending={pending === 'forget'}
        pendingLabel={tc('forget.pending')}
        error={failure?.action === 'forget' ? failure.message : undefined}
        onConfirm={() => void send({ action: 'forget' })}
      />
    </section>
  )
}
