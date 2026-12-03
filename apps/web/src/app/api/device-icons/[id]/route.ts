import { NextResponse } from 'next/server'
import { readStoredAppIcon } from '@/server/app-icons/store'
import { getAccessibleApplication } from '@/server/orchestrator/applications/actions/common/action-helpers'

export const GET = async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params

  try {
    await getAccessibleApplication(id, { response: 'api' })
    const icon = await readStoredAppIcon(id)
    if (!icon) {
      return NextResponse.json({ message: 'Not found' }, { status: 404 })
    }

    return new NextResponse(icon.buffer, {
      headers: {
        'content-type': icon.mimeType,
        'cache-control': 'private, no-store'
      }
    })
  } catch {
    return NextResponse.json({ message: 'Not found' }, { status: 404 })
  }
}
