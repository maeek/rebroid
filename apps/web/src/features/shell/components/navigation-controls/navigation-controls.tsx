import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { InstallAppItem } from '../../pwa-install/install-app-item'
import { NewReleaseItem } from '../../release-notice/new-release-item'
import { NavigationAccount } from './account'
import { NotificationBell } from './notification-bell'
import { navigationPopupPositions } from './popup-position'
import type { ShellUser } from '@/shared/contracts/shell-user'

export const NavigationControls = ({ user, placement }: { user: ShellUser; placement: 'sidebar' | 'rail' }) => {
  const t = useTranslations('shell.navigation')
  const compact = placement === 'rail'
  const offerClassName = compact ? 'mt-3 -mb-2' : 'mx-3 mt-2 -mb-2'
  return (
    <div className={cn('flex shrink-0 flex-col', compact && 'w-16 items-center')}>
      <NewReleaseItem
        variant={placement}
        className={offerClassName}
      />
      <InstallAppItem
        variant={placement}
        className={offerClassName}
      />
      <div
        role='group'
        aria-label={t('controls')}
        className={cn(
          'flex shrink-0 items-center',
          compact ? 'w-16 flex-col-reverse justify-center gap-1 py-3' : 'gap-1 px-3 py-3'
        )}
      >
        <div className={cn('min-w-0', !compact && 'flex-1')}>
          <NavigationAccount
            initialUser={user}
            popupPosition={compact ? navigationPopupPositions.beside : navigationPopupPositions.sidebar}
            showName={!compact}
          />
        </div>
        <NotificationBell
          withJobs={user.isPlatformAdmin}
          popupPosition={navigationPopupPositions.beside}
        />
      </div>
    </div>
  )
}
