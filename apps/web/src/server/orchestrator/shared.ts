import { revalidatePath } from 'next/cache'

export const revalidateApplicationList = () => {
  revalidatePath('/devices')
}

export const revalidateApplicationDetail = (id: string) => {
  revalidatePath(`/devices/${id}`)
}

export const revalidateOrchestratorPages = () => {
  revalidatePath('/platform')
  revalidatePath('/platform/services')
}

export const revalidateOrchestratorSettingsPage = () => {
  revalidatePath('/platform')
}
