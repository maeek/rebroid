import { cn } from '@/lib/utils'

/** A physical handset centered in the same square slot as a virtual device icon, drawn like the gallery's device frame. */
export function ExternalDeviceArtwork({ className }: { className?: string }) {
  return (
    <span
      aria-hidden='true'
      data-artwork='external-device'
      className={cn('inline-grid size-6 shrink-0 place-items-center', className)}
    >
      <span className='flex h-11/12 aspect-[9/19] justify-center rounded-[26%/12%] bg-[#24272d] p-[7%] shadow-[inset_0_0_0_1px_#3a3e47]'>
        <span className='flex size-full justify-center rounded-[22%/10%] bg-[#0c0d10] pt-[12%]'>
          <span className='size-[14%] rounded-full bg-black shadow-[inset_0_0_0_1px_rgb(255_255_255/8%)]' />
        </span>
      </span>
    </span>
  )
}
