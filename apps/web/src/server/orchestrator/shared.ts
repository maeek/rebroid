import { revalidatePath } from 'next/cache'
import { pagePath } from '@/shared/navigation/path'

export const revalidateApplicationList = () => {
  revalidatePath(pagePath('/machines'))
}

export const revalidateApplicationDetail = (id: string) => {
  revalidatePath(pagePath('/machines/android/[slug]', { slug: id }), 'layout')
}

export const revalidateOrchestratorPages = () => {
  revalidatePath(pagePath('/admin'))
  revalidatePath(pagePath('/admin/system/health'))
}

export const revalidateOrchestratorSettingsPage = () => {
  revalidatePath(pagePath('/admin'))
}
