'use client'

import { createContext, useContext, useRef, useState, useTransition, type ReactNode } from 'react'
import { IconPlugConnectedX } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationButton } from '@/components/ui/mutation-button'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { useIsBusyMachine } from '@/shared/model/workflows/busy-machines'
import { deviceRef } from '@/shared/model/workflows/machine-refs'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'

const DisconnectContext = createContext<{ pending: boolean; disconnect: () => void } | null>(null)

/** Disconnects one external device at a time and reads the page again. It asks first while a run uses the device. */
export const useDeviceDisconnect = () => {
  const t = useTranslations('applications.externalDevices.disconnect')
  const failureText = useFailureText()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const running = useRef(false)
  const isBusyMachine = useIsBusyMachine()
  const [asked, setAsked] = useState<string | null>(null)
  const send = (deviceId: string) => {
    if (pending || running.current) return
    running.current = true
    startTransition(async () => {
      try {
        await sendBff(externalDeviceBffPath + '/' + encodeURIComponent(deviceId), { action: 'disconnect' })
        router.refresh()
      } catch (error) {
        toast({
          title: t('failedTitle'),
          ...failureText.toastFields(error, t('failedFallback')),
          variant: 'danger'
        })
      } finally {
        running.current = false
      }
    })
  }
  return {
    pending,
    disconnect: (deviceId: string) => {
      if (isBusyMachine({ kind: 'external', id: deviceId })) setAsked(deviceId)
      else send(deviceId)
    },
    dialog: (
      <ConfirmMutationDialog
        open={asked !== null}
        tone='warning'
        title={t('confirm.title')}
        description={
          <RunAwareDescription machines={[deviceRef({ id: asked ?? undefined }, undefined)]}>
            {t('confirm.description')}
          </RunAwareDescription>
        }
        confirmLabel={t('action')}
        pendingLabel={t('pending')}
        onConfirm={() => {
          if (asked) send(asked)
          setAsked(null)
        }}
        onOpenChange={open => {
          if (!open) setAsked(null)
        }}
      />
    )
  }
}

export function DeviceDisconnectProvider({ deviceId, children }: { deviceId?: string; children: ReactNode }) {
  const { pending, disconnect, dialog } = useDeviceDisconnect()
  return (
    <DisconnectContext.Provider
      value={{
        pending,
        disconnect: () => {
          if (deviceId) disconnect(deviceId)
        }
      }}
    >
      {children}
      {dialog}
    </DisconnectContext.Provider>
  )
}

export function DeviceDisconnectButton({ disabled, fallback }: { disabled?: boolean; fallback?: ReactNode }) {
  const t = useTranslations('applications.externalDevices.disconnect')
  const action = useContext(DisconnectContext)
  if (!action) return fallback
  return (
    <MutationButton
      variant='secondary'
      pending={action.pending}
      disabled={disabled || action.pending}
      pendingLabel={t('pending')}
      onClick={action.disconnect}
    >
      <IconPlugConnectedX aria-hidden />
      {t('action')}
    </MutationButton>
  )
}

/** The same in the heading of the device's page, which hands it to the bar of a phone. */
export function DeviceHeadingDisconnect() {
  const t = useTranslations('applications.externalDevices.disconnect')
  const action = useContext(DisconnectContext)
  if (!action) return null
  return (
    <PageBarAction
      place='heading'
      icon={IconPlugConnectedX}
      label={action.pending ? t('pending') : t('action')}
      pending={action.pending}
      onClick={action.disconnect}
    >
      <DeviceDisconnectButton />
    </PageBarAction>
  )
}
