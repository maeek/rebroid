import { Skeleton } from '@/components/ui/skeleton'

export const RemoteDesktopViewerLoading = () => (
  <main className='flex h-dvh flex-col overflow-hidden bg-background'>
    <Skeleton className='h-10 w-full rounded-none' />
    <Skeleton className='min-h-0 flex-1 rounded-none' />
  </main>
)
