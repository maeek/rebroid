import { toast } from '@/hooks/use-toast'
import { failureToastFields } from '@/lib/error-utils'

export const downloadDataUrl = (dataUrl: string, fileName: string) => {
  const link = document.createElement('a')
  link.href = dataUrl
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export const runtimeActionErrorToast = (title: string, error: unknown) => {
  toast({
    title,
    ...failureToastFields(error),
    variant: 'danger'
  })
}
