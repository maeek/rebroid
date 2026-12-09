'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode
} from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  externalDeviceBffPath,
  type ExternalDevice,
  type ExternalDeviceAvailability
} from '@/shared/contracts/external-device'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { ExternalDeviceRegistrationDialog } from '../pages/register-device/registration-dialog'

/** Opens the Connect existing device dialog when a page links here; also the fallback when scripts have not loaded. */
export const connectDeviceHref = '/devices/new?kind=external'
/** Added to a destination to open the dialog after navigating, for example from the Add device chooser. */
const connectParam = 'connect'

type ConnectAccess = {
  availability: ExternalDeviceAvailability
  canEnroll: boolean
  canConnect: boolean
  administrator: boolean
}

const ConnectDeviceContext = createContext<(() => Promise<void>) | null>(null)

/** Lets any page open the Connect existing device dialog in place, without leaving the current page. */
export function ConnectDeviceProvider({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [access, setAccess] = useState<ConnectAccess>()
  const [open, setOpen] = useState(false)
  const loading = useRef(false)

  const openDialog = useCallback(async () => {
    if (loading.current) return
    loading.current = true
    try {
      const inventory = await getBff<ConnectAccess>(externalDeviceBffPath)
      if (!inventory.canEnroll || !inventory.availability.enabled) {
        toast({
          variant: 'warning',
          title: 'Connecting devices is unavailable',
          description: inventory.canEnroll
            ? 'External devices are turned off or their broker is not ready.'
            : 'Ask an administrator for the Enroll external devices privilege.'
        })
        return
      }
      setAccess(inventory)
      setOpen(true)
    } catch (cause) {
      toast({
        variant: 'danger',
        title: 'Could not open device connection',
        description: cause instanceof Error ? cause.message : 'Try again in a moment.'
      })
    } finally {
      loading.current = false
    }
  }, [])

  // A link such as /devices?connect=external arrives here after navigation: open the dialog and tidy the address.
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get(connectParam) !== 'external') return
    url.searchParams.delete(connectParam)
    router.replace(url.pathname + url.search + url.hash, { scroll: false })
    void openDialog()
  }, [pathname, router, openDialog])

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

/** Returns a function that opens the Connect existing device dialog, or null outside the protected shell. */
export const useConnectDevice = () => useContext(ConnectDeviceContext)

const isPlainClick = (event: MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

/** A link to connect a device that opens the dialog in place; a new-tab click still follows the link. */
export function ConnectDeviceLink({ onClick, ...props }: Omit<ComponentProps<typeof Link>, 'href'>) {
  const openDialog = useConnectDevice()
  return (
    <Link
      {...props}
      href={connectDeviceHref}
      prefetch={false}
      onClick={event => {
        onClick?.(event)
        if (event.defaultPrevented || !openDialog || !isPlainClick(event)) return
        event.preventDefault()
        void openDialog()
      }}
    />
  )
}
