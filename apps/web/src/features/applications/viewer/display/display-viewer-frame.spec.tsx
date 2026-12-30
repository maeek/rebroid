import { viewerMessageType } from '@rebroid/core/android/viewer-messages'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { startViewerInputRecording } from '@/shared/model/viewer-input-recording'
import { viewerControlCommandEventType } from '../player/viewer-keyboard-relay'
import { DisplayViewerFrame } from './display-viewer-frame'

it('only accepts display activation from its own viewer frame and origin', () => {
  const onActivate = vi.fn()
  render(
    <DisplayViewerFrame
      src='/viewer/main'
      keyboardCaptureEnabled={false}
      onActivate={onActivate}
    />
  )
  const frame = screen.getByTitle<HTMLIFrameElement>('display viewer')
  const activate = (source: Window, origin: string) =>
    window.dispatchEvent(
      new MessageEvent('message', { source, origin, data: { type: 'rebroid-viewer-activate-display' } })
    )
  activate(window, window.location.origin)
  activate(frame.contentWindow!, 'https://other.example')
  expect(onActivate).not.toHaveBeenCalled()
  activate(frame.contentWindow!, window.location.origin)
  expect(onActivate).toHaveBeenCalledOnce()
})

it('routes parent keyboard input to one active display and correlates a targeted control result', () => {
  const frames = (active: 'main' | 'virtual') => (
    <>
      <DisplayViewerFrame
        src='/viewer/main'
        surfaceId='main'
        isActive={active === 'main'}
        keyboardCaptureEnabled
      />
      <DisplayViewerFrame
        src='/viewer/virtual'
        surfaceId='virtual'
        isActive={active === 'virtual'}
        keyboardCaptureEnabled
      />
    </>
  )
  const { rerender } = render(frames('main'))
  const [main, virtual] = screen.getAllByTitle<HTMLIFrameElement>('display viewer')
  const mainWindow = main.contentWindow!
  const virtualWindow = virtual.contentWindow!
  const mainPost = vi.spyOn(mainWindow, 'postMessage')
  const virtualPost = vi.spyOn(virtualWindow, 'postMessage')
  const record = (message: unknown) => message as { type?: string; requestId?: string; eventType?: string }
  const keyMessages = (spy: typeof mainPost) =>
    spy.mock.calls.filter(([message]) => record(message).type === viewerMessageType.keyboardEvent)

  fireEvent.keyDown(window, { code: 'KeyA', key: 'a' })
  expect(keyMessages(mainPost)).toHaveLength(1)
  expect(keyMessages(virtualPost)).toHaveLength(0)
  rerender(frames('virtual'))
  fireEvent.keyDown(window, { code: 'KeyB', key: 'b' })
  expect(keyMessages(mainPost).map(([message]) => record(message).eventType)).toEqual(['keydown', 'keyup'])
  expect(keyMessages(virtualPost)).toHaveLength(1)
  fireEvent.keyUp(window, { code: 'KeyA', key: 'a' })
  expect(keyMessages(virtualPost)).toHaveLength(1)

  const onResult = vi.fn()
  const command = new CustomEvent(viewerControlCommandEventType, {
    cancelable: true,
    detail: { command: 'home', surfaceId: 'virtual', onResult }
  })
  expect(window.dispatchEvent(command)).toBe(false)
  const outgoing = virtualPost.mock.calls
    .map(([message]) => record(message))
    .find(message => message.type === viewerMessageType.controlEvent)
  expect(outgoing?.requestId).toBeDefined()
  const reply = (source: Window) => {
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source,
        data: { type: viewerMessageType.controlResult, requestId: outgoing?.requestId, ok: true }
      })
    )
  }
  reply(mainWindow)
  expect(onResult).not.toHaveBeenCalled()
  reply(virtualWindow)
  expect(onResult).toHaveBeenCalledOnce()
})

it('toggles compact presentation without replacing the frame and blocks its commands', () => {
  const frame = (compact: boolean) => (
    <DisplayViewerFrame
      src='/viewer/main'
      surfaceId='main'
      keyboardCaptureEnabled
      compact={compact}
    />
  )
  const { rerender } = render(frame(false))
  const viewer = screen.getByTitle<HTMLIFrameElement>('display viewer')
  const post = vi.spyOn(viewer.contentWindow!, 'postMessage')

  rerender(frame(true))
  expect(screen.getByTitle('display viewer')).toBe(viewer)
  expect(viewer).toHaveAttribute('data-viewer-compact')
  expect(post).toHaveBeenCalledWith(
    { type: 'rebroid-viewer-presentation', compact: true, minimizeShortcutEnabled: false },
    window.location.origin
  )
  const send = (surfaceId?: string) =>
    window.dispatchEvent(
      new CustomEvent(viewerControlCommandEventType, {
        cancelable: true,
        detail: { command: 'home', surfaceId }
      })
    )
  expect(send()).toBe(true)
  expect(send('main')).toBe(true)

  rerender(frame(false))
  expect(screen.getByTitle('display viewer')).toBe(viewer)
  expect(viewer).not.toHaveAttribute('data-viewer-compact')
  expect(send('main')).toBe(false)
})

it('accepts the minimize shortcut only from its own frame when keyboard capture is off', () => {
  const onMinimizeShortcut = vi.fn()
  const frame = (keyboardCaptureEnabled: boolean) => (
    <DisplayViewerFrame
      src='/viewer/main'
      keyboardCaptureEnabled={keyboardCaptureEnabled}
      onMinimizeShortcut={onMinimizeShortcut}
    />
  )
  const { rerender } = render(frame(false))
  const viewer = screen.getByTitle<HTMLIFrameElement>('display viewer')
  const reportShortcut = (source: Window, origin: string) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        source,
        origin,
        data: { type: 'rebroid-viewer-minimize-shortcut' }
      })
    )

  reportShortcut(window, window.location.origin)
  reportShortcut(viewer.contentWindow!, 'https://untrusted.example')
  expect(onMinimizeShortcut).not.toHaveBeenCalled()

  reportShortcut(viewer.contentWindow!, window.location.origin)
  expect(onMinimizeShortcut).toHaveBeenCalledOnce()

  rerender(frame(true))
  reportShortcut(viewer.contentWindow!, window.location.origin)
  expect(onMinimizeShortcut).toHaveBeenCalledOnce()
})

it.each([true, false])('opens workspace search from the focused frame with keyboard capture %s', capture => {
  render(
    <DisplayViewerFrame
      src='/viewer/main'
      keyboardCaptureEnabled={capture}
    />
  )
  const frame = screen.getByTitle<HTMLIFrameElement>('display viewer')
  const target = frame.contentWindow!
  const post = vi.spyOn(target, 'postMessage')
  const open = vi.fn((event: Event) => event.preventDefault())
  window.addEventListener('rebroid-open-workspace-search', open, { once: true })
  fireEvent.keyDown(target, { key: 'k', code: 'KeyK', metaKey: true })
  expect(open).toHaveBeenCalledOnce()
  expect(post).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: viewerMessageType.keyboardEvent }),
    expect.anything()
  )
})

it('asks only the recorded device to report its input and passes the input on', () => {
  render(
    <>
      <DisplayViewerFrame
        src='/viewer/recorded'
        deviceId='recorded'
        keyboardCaptureEnabled={false}
      />
      <DisplayViewerFrame
        src='/viewer/other'
        deviceId='other'
        keyboardCaptureEnabled={false}
      />
    </>
  )
  const [recorded, other] = screen.getAllByTitle<HTMLIFrameElement>('display viewer')
  const recordedPost = vi.spyOn(recorded.contentWindow!, 'postMessage')
  const otherPost = vi.spyOn(other.contentWindow!, 'postMessage')
  const recordRequests = (spy: typeof recordedPost) =>
    spy.mock.calls
      .map(([message]) => message as { type?: string; enabled?: boolean })
      .filter(message => message.type === viewerMessageType.recordInput)
  const onInput = vi.fn()
  let stop = () => {}
  act(() => {
    stop = startViewerInputRecording('recorded', onInput)
  })
  expect(recordRequests(recordedPost).at(-1)).toMatchObject({ enabled: true })
  expect(recordRequests(otherPost).every(message => !message.enabled)).toBe(true)

  const report = (source: Window, input: unknown) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        source,
        origin: window.location.origin,
        data: { type: viewerMessageType.recordedInput, input }
      })
    )
  report(recorded.contentWindow!, { kind: 'tap', point: { x: 0.25, y: 0.5 } })
  report(other.contentWindow!, { kind: 'tap', point: { x: 0.9, y: 0.9 } })
  report(recorded.contentWindow!, { kind: 'tap', point: { x: 5, y: 0.5 } })
  expect(onInput.mock.calls).toEqual([[{ kind: 'tap', point: { x: 0.25, y: 0.5 } }]])

  act(() => stop())
  expect(recordRequests(recordedPost).at(-1)).toMatchObject({ enabled: false })
})

it('asks its viewer to fit the display, but not while steps are recorded on the device', () => {
  const frame = (fitDisplay?: boolean) => (
    <DisplayViewerFrame
      src='/viewer/main'
      deviceId='device'
      keyboardCaptureEnabled={false}
      fitDisplay={fitDisplay}
    />
  )
  const { rerender } = render(frame())
  const post = vi.spyOn(screen.getByTitle<HTMLIFrameElement>('display viewer').contentWindow!, 'postMessage')
  const requests = () =>
    post.mock.calls
      .map(([message]) => message as { type?: string; enabled?: boolean })
      .filter(message => message.type === viewerMessageType.displayFit)
      .map(message => message.enabled)
  fireEvent.load(screen.getByTitle('display viewer'))
  // A display that keeps its own size is left alone.
  expect(requests()).toEqual([])
  rerender(frame(true))
  expect(requests()).toEqual([true])
  let stop = () => {}
  act(() => {
    stop = startViewerInputRecording('device', vi.fn())
  })
  expect(requests()).toEqual([true, false])
  act(() => stop())
  rerender(frame(false))
  expect(requests()).toEqual([true, false, true, false])
})
