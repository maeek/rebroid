'use client'

import { createContext, useContext, useRef, useTransition, type ReactNode } from 'react'
import { IconPlugConnectedX } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'

const DisconnectContext = createContext<{ pending: boolean; disconnect: () => void } | null>(null)

/** Disconnects one external device at a time and reads the page again. */
export const useDeviceDisconnect = () => {
  const t = useTranslations('applications.externalDevices.disconnect')
  const failureText = useFailureText()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const running = useRef(false)
  const disconnect = (deviceId: string) => {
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
  return { pending, disconnect }
}

export function DeviceDisconnectProvider({ deviceId, children }: { deviceId?: string; children: ReactNode }) {
  const { pending, disconnect } = useDeviceDisconnect()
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
