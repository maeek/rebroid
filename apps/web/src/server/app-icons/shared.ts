import { revalidatePath } from 'next/cache'

export const revalidateAppIconPaths = (appId: string) => {
  revalidatePath('/devices')
  revalidatePath(`/devices/${appId}`)
}
