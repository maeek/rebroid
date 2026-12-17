import { revalidatePath } from 'next/cache'

export const revalidateApplicationList = () => {
  revalidatePath('/machines')
}

export const revalidateApplicationDetail = (id: string) => {
  revalidatePath(`/machines/android/${id}`)
}

export const revalidateOrchestratorPages = () => {
  revalidatePath('/platform')
  revalidatePath('/platform/services')
}

export const revalidateOrchestratorSettingsPage = () => {
  revalidatePath('/platform')
}
