import type { ComponentProps } from 'react'
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewerStreamOverlay } from './viewer-stream-overlay'
import type { ScreenStage } from '@/shared/ui/screen-stage/screen-stage'
import type { ViewerStreamStatus, ViewerStreamStatusCode } from '@rebroid/core/android/viewer-stream'

type StageProps = ComponentProps<typeof ScreenStage>
const seen = vi.hoisted(() => ({ stage: null as unknown, frame: null as unknown }))
const stage = () => seen.stage as StageProps
const picture = { image: {} as HTMLCanvasElement, rect: { x: 0, y: 0, width: 1, height: 1 } }

vi.mock('@/shared/ui/screen-stage/screen-stage', () => ({
  ScreenStage: (props: StageProps) => {
    seen.stage = props
    return props.mood === 'live' ? null : <div>{props.children}</div>
  }
}))
vi.mock('@/shared/ui/screen-stage/held-picture', () => ({
  holdFramePicture: (frame: unknown) => {
    seen.frame = frame
    return picture
  }
}))

const blocked = (code: ViewerStreamStatusCode): ViewerStreamStatus => ({
  code,
  severity: 'error',
  blocking: true,
  message: ''
})

const display = (status?: ViewerStreamStatus) => (
  <div>
    <iframe title='Display' />
    <ViewerStreamOverlay
      status={status}
      retryAction={{ label: 'Retry display', onClick: () => undefined }}
    />
  </div>
)

beforeEach(() => {
  seen.stage = null
  seen.frame = null
})

describe('ViewerStreamOverlay', () => {
  it('stays out of the way of a display that streams', () => {
    render(display())
    expect(stage().mood).toBe('live')
    expect(seen.frame).toBeNull()
  })

  it("keeps the display's last picture while it reconnects, and lets it go once it is back", () => {
    const { rerender } = render(display())
    rerender(display(blocked('reconnecting')))
    expect(seen.frame).toBe(screen.getByTitle('Display'))
    expect(stage()).toMatchObject({ mood: 'tuning', picture })
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry display' })).not.toBeInTheDocument()

    rerender(display())
    expect(stage()).toMatchObject({ mood: 'live', picture })
    act(() => stage().onOpened?.())
    expect(stage().picture).toBeNull()
  })

  it('offers a retry once the stream failed', () => {
    render(display(blocked('stream-error')))
    expect(stage().mood).toBe('lost')
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry display' })).toBeInTheDocument()
  })

  it('keeps nothing of the display of an expired session', () => {
    render(display(blocked('session-expired')))
    expect(stage().picture).toBeNull()
  })
})
