import { OcrPageEntry } from '@/features/platform/pages/ocr/page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function OcrPage() {
  await requireFeature('feature.ocr')
  return <OcrPageEntry />
}
