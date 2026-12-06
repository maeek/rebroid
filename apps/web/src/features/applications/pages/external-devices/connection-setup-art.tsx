import type { ReactNode } from 'react'
import {
  IconBell,
  IconBrandAndroid,
  IconCheck,
  IconDeviceDesktop,
  IconShieldCheck,
  IconUsb,
  IconWifi
} from '@tabler/icons-react'
import { Skeleton } from '@/components/ui/skeleton'
import styles from './connection-setup.module.css'
import type { ExternalDevice } from '@/shared/contracts/external-device'

function ConnectionSetupProgress({ step }: { step?: number }) {
  return (
    <ol
      aria-label='Device setup progress'
      className={styles.progress}
    >
      {['Connect', 'Verify', 'Open live screen'].map((label, index) => {
        const complete = step !== undefined && index + 1 < step
        return (
          <li
            key={label}
            aria-current={index + 1 === step ? 'step' : undefined}
            data-complete={complete}
          >
            <span
              className={styles.number}
              aria-hidden
            >
              {complete ? <IconCheck size={15} /> : index + 1}
            </span>
            <span>
              {label}
              {complete && <span className='sr-only'>, complete</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function ConnectionSetupArt({ step, transport }: { step: number; transport?: ExternalDevice['transport'] }) {
  const ConnectionIcon = transport === 'usb' ? IconUsb : IconWifi
  const phoneCode = step === 2 && transport === 'tcp'
  return (
    <div
      key={step}
      data-step={step}
      className={styles.scene}
    >
      {step === 3 && (
        <div className={styles.window}>
          <div className={styles.chrome}>
            <i />
            <i />
            <i />
          </div>
        </div>
      )}
      <div className={styles.handset}>
        {step === 1 && (
          <ConnectionIcon
            size={34}
            stroke={1.4}
          />
        )}
        {step === 2 && !phoneCode && (
          <IconShieldCheck
            size={40}
            stroke={1.4}
          />
        )}
        {step === 3 && (
          <IconBrandAndroid
            size={34}
            stroke={1.4}
          />
        )}
      </div>
      {step === 1 && (
        <div className={styles.peer}>
          <IconDeviceDesktop
            size={34}
            stroke={1.4}
          />
        </div>
      )}
      {phoneCode && (
        <div className={styles.notification}>
          <div className={styles.sender}>
            <IconBell size={14} /> Shell
          </div>
          <strong>Rebroid device verification</strong>
          <div className={styles.digits}>••• •••</div>
        </div>
      )}
    </div>
  )
}

export function ConnectionSetupStage({
  step,
  transport,
  children
}: {
  step?: number
  transport?: ExternalDevice['transport']
  children: ReactNode
}) {
  return (
    <>
      <ConnectionSetupProgress step={step} />
      <div className={styles.stage}>
        <div
          aria-hidden='true'
          className={styles.art}
        >
          {step !== undefined && (
            <ConnectionSetupArt
              step={step}
              transport={transport}
            />
          )}
        </div>
        <div className={styles.instructions}>{children}</div>
      </div>
    </>
  )
}

export function ConnectionSetupLoading() {
  return (
    <section
      aria-label='Device connection setup'
      aria-busy='true'
      className={styles.setup}
    >
      <ConnectionSetupStage>
        <div>
          <div className='flex items-start justify-between gap-3'>
            <Skeleton className='h-9 w-3/4 max-w-xs' />
            <Skeleton className='size-9 shrink-0 rounded-full' />
          </div>
          <div className={styles.help}>
            <Skeleton className='h-5 w-full' />
          </div>
        </div>
        <div className={styles.actions}>
          <Skeleton className='w-32' />
        </div>
      </ConnectionSetupStage>
    </section>
  )
}
