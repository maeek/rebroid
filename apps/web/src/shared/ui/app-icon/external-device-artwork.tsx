import { cn } from '@/lib/utils'

/** A physical handset centered in the same square slot as a virtual device icon. */
export function ExternalDeviceArtwork({ className }: { className?: string }) {
  return (
    <span
      aria-hidden='true'
      data-artwork='external-device'
      className={cn('inline-grid size-6 shrink-0 place-items-center', className)}
    >
      <span className='flex h-11/12 aspect-[13/22] justify-center rounded-[23%/14%] border border-slate-400 bg-linear-to-br from-slate-600 to-slate-900'>
        <span className='mt-[8%] h-px w-1/3 rounded-full bg-slate-300' />
      </span>
    </span>
  )
}
