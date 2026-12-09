import { IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ConnectDeviceLink, connectDeviceHref } from '@/features/applications/connect-device/connect-device-dialog'
import type { OverviewAddDevice } from '@/features/platform/components/platform-recent-apps'

/** Overview's one creation action: the chooser when both kinds are allowed, else straight to the allowed kind. */
export function OverviewAddDeviceButton({ action }: { action?: OverviewAddDevice | null }) {
  if (!action) return null
  const content = (
    <>
      <IconPlus aria-hidden />
      {action.label}
    </>
  )
  return (
    <Button
      asChild
      size='sm'
    >
      {action.href === connectDeviceHref ? (
        <ConnectDeviceLink>{content}</ConnectDeviceLink>
      ) : (
        <Link href={action.href}>{content}</Link>
      )}
    </Button>
  )
}
