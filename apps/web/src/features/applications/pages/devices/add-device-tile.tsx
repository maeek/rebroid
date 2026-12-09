import Link from 'next/link'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { useDeviceGalleryItemProps } from '@/shared/ui/app-icon/device-gallery'
import { DeviceFrameAdd } from '@/shared/ui/device-frame/device-frame'
import { ConnectDeviceLink, connectDeviceHref } from '../../connect-device/connect-device-dialog'

const tileClassName = cn(focusRingClassName, 'flex w-full flex-col items-center rounded-panel px-1.5 pt-3 pb-2')

/** The last tile in a device gallery: a compact dashed target that starts adding another device. */
export function AddDeviceTile({ href, label }: { href: string; label: string }) {
  const gallery = useDeviceGalleryItemProps()
  return (
    <li
      className='min-w-0'
      data-device-compact=''
      {...gallery}
    >
      {href === connectDeviceHref ? (
        <ConnectDeviceLink className={tileClassName}>
          <DeviceFrameAdd label={label} />
        </ConnectDeviceLink>
      ) : (
        <Link
          href={href}
          className={tileClassName}
        >
          <DeviceFrameAdd label={label} />
        </Link>
      )}
    </li>
  )
}
