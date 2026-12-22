import { OcrPageEntry } from '@/features/platform/pages/ocr/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/integrations/ocr')

export default async function OcrPage() {
  await requireFeature('feature.ocr')
  return <OcrPageEntry />
}
