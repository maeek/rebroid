'use client'

import { createContext, useContext, type ComponentProps, type MouseEvent } from 'react'
import Link from 'next/link'
import { connectExternalDeviceHref } from '@/shared/model/machines/machine-kinds'

/** Opens the Connect existing device dialog when a page links here; also the fallback when scripts have not loaded. */
export const connectDeviceHref = connectExternalDeviceHref

/** Opens the Connect existing device dialog in place; provided by the dialog's owner inside the protected shell. */
export const ConnectDeviceContext = createContext<(() => Promise<void>) | null>(null)

/** Returns a function that opens the Connect existing device dialog, or null outside the protected shell. */
const useConnectDevice = () => useContext(ConnectDeviceContext)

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
