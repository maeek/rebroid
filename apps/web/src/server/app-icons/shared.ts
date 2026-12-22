import { revalidatePath } from 'next/cache'
import { pagePath } from '@/shared/navigation/path'

export const revalidateAppIconPaths = (appId: string) => {
  revalidatePath(pagePath('/machines'))
  revalidatePath(pagePath('/machines/android/[slug]', { slug: appId }), 'layout')
}
