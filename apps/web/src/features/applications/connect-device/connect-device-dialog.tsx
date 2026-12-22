'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  externalDeviceBffPath,
  type ExternalDevice,
  type ExternalDeviceAvailability
} from '@/shared/contracts/external-device'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { ConnectDeviceContext } from '@/shared/ui/device-frame/connect-device-link'
import { ExternalDeviceRegistrationDialog } from '../pages/register-device/registration-dialog'
import type { Route } from 'next'

/** Added to an address to open the dialog after navigating, for example from the New machine chooser. */
const connectParam = 'connect'

type ConnectAccess = {
  availability: ExternalDeviceAvailability
  canEnroll: boolean
  canConnect: boolean
  administrator: boolean
}

/** Lets any page open the Connect existing device dialog in place, without leaving the current page. */
export function ConnectDeviceProvider({ children }: { children: ReactNode }) {
  const t = useTranslations('applications.connectDevice')
  const failureText = useFailureText()
  const router = useRouter()
  const connecting = useSearchParams().get(connectParam) === 'external'
  const [access, setAccess] = useState<ConnectAccess>()
  const [open, setOpen] = useState(false)
  const loading = useRef(false)
  const { isFeatureEnabled } = useFeatureFlags()
  // External devices need Android: with either off there is nothing to ask the orchestrator.
  const externalDevicesOn = isFeatureEnabled('feature.external-devices')

  const openDialog = useCallback(async () => {
    if (loading.current) return
    if (!externalDevicesOn) {
      toast({ variant: 'warning', title: t('unavailableTitle'), description: t('unavailableOff') })
      return
    }
    loading.current = true
    try {
      const inventory = await getBff<ConnectAccess>(externalDeviceBffPath)
      if (!inventory.canEnroll || !inventory.availability.enabled) {
        toast({
          variant: 'warning',
          title: t('unavailableTitle'),
          description: inventory.canEnroll ? t('unavailableOff') : t('unavailableNoPrivilege')
        })
        return
      }
      setAccess(inventory)
      setOpen(true)
    } catch (cause) {
      failureText.toast(t('openFailed'), cause)
    } finally {
      loading.current = false
    }
  }, [externalDevicesOn, t, failureText])

  // A link such as /machines?connect=external arrives here after navigation: open the dialog and tidy the address.
  useEffect(() => {
    if (!connecting) return
    const url = new URL(window.location.href)
    url.searchParams.delete(connectParam)
    router.replace((url.pathname + url.search + url.hash) as Route, { scroll: false })
    // The dialog opens after its access check resolves, in response to the address bar.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void openDialog()
  }, [connecting, router, openDialog])

  const showDevice = (device: ExternalDevice) => {
    setOpen(false)
    router.push(externalDeviceHref(device.id, 'connection'))
  }

  return (
    <ConnectDeviceContext.Provider value={openDialog}>
      {children}
      {access ? (
        <ExternalDeviceRegistrationDialog
          open={open}
          canEnrollUsb={access.administrator && access.availability.usb === 'configured'}
          canConnect={access.canConnect}
          canManageBroker={access.administrator}
          onClose={() => setOpen(false)}
          onRegistered={showDevice}
        />
      ) : null}
    </ConnectDeviceContext.Provider>
  )
}
