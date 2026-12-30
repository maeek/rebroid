import { useTranslations } from 'next-intl'
import { useBusyMachines } from '@/shared/model/workflows/busy-machines'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import { useMachineRunText } from '@/shared/ui/machine-state/machine-run-mark'

/**
 * Says over the top of an Android screen that a run uses the device. A person's input is not blocked there, as it is
 * on the other machines, so it also says what that can do. It takes no clicks.
 */
export const ViewerRunNotice = ({ deviceId, compact }: { deviceId: string; compact: boolean }) => {
  const t = useTranslations('sharedUi.machineRunMark')
  const textOf = useMachineRunText()
  // The screen knows its device by id only, and no two devices share one.
  const [busy] = useBusyMachines([
    { kind: 'managed', id: deviceId },
    { kind: 'external', id: deviceId }
  ])
  if (!busy) return null
  const { label, full } = textOf(busy)
  const Icon = resourceIcons.workflow
  return (
    <div className='@container pointer-events-none absolute inset-x-2 top-2 z-10 flex justify-center'>
      <span
        role='status'
        aria-label={compact ? full : `${full}. ${t('input')}`}
        className='flex max-w-full items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-2xs text-white'
      >
        <Icon
          aria-hidden
          className='size-3 shrink-0'
        />
        <span className='truncate'>
          {label}
          {compact ? null : <span className='hidden @min-[22rem]:inline'>{`. ${t('input')}`}</span>}
        </span>
      </span>
    </div>
  )
}
