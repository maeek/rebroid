import { revalidatePath } from 'next/cache'

export const revalidateAppIconPaths = (appId: string) => {
  revalidatePath('/machines')
  revalidatePath(`/machines/android/${appId}`)
}
