import type { AutomationAiProviderModelDownload } from '@/shared/contracts/ai-provider'

export const isModelDownloadActive = (download: Pick<AutomationAiProviderModelDownload, 'status'>) =>
  download.status === 'queued' || download.status === 'running'
