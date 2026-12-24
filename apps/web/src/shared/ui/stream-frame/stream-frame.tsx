'use client'

import { useEffect, useEffectEvent, useImperativeHandle, useRef, type Ref } from 'react'
import { parseMessageFromStream, type MessageFromStream, type MessageToStream } from './stream-messages'

/** How long the page of a stream may take to say that it is there. */
export const readyWithinMs = 10_000

export type StreamFrameHandle = {
  /** Reaches the page of the stream only: another page in the frame has another origin, and the browser drops it. */
  post: (message: MessageToStream) => void
  focus: () => void
  size: () => { width: number; height: number } | null
}

/**
 * The page of a stream, on an origin of its own. That origin is what keeps a container away from Rebroid, so the frame
 * has no `sandbox`, which would break the client. It hears only this frame, and only while the page of the stream is
 * in it.
 *
 * `clipboard-write` is not among the permissions: the client would write what the container copies to the clipboard by
 * itself, and that is for the person to decide. The console writes it when they do. Not every browser holds a frame to
 * this permission, so the page of the stream refuses it to the client too.
 */
export const StreamFrame = ({
  handle,
  url,
  title,
  readsClipboard,
  onMessage,
  onUnreachable
}: {
  handle: Ref<StreamFrameHandle>
  url: string
  title: string
  /** Pasting in the container takes the text from this browser's clipboard. */
  readsClipboard: boolean
  onMessage: (message: MessageFromStream) => void
  /** The page did not load in time, or something else is in its place. */
  onUnreachable: () => void
}) => {
  const frame = useRef<HTMLIFrameElement>(null)
  const { origin } = new URL(url)
  const heard = useEffectEvent(onMessage)
  const missed = useEffectEvent(onUnreachable)

  useEffect(() => {
    const timer = window.setTimeout(() => missed(), readyWithinMs)
    const listen = ({ source, origin: sender, data }: MessageEvent<unknown>) => {
      if (sender !== origin || !source || source !== frame.current?.contentWindow) return
      const message = parseMessageFromStream(data)
      if (!message) return
      if (message.type === 'ready') window.clearTimeout(timer)
      heard(message)
    }
    window.addEventListener('message', listen)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('message', listen)
    }
  }, [origin])

  useImperativeHandle(
    handle,
    () => ({
      post: message => frame.current?.contentWindow?.postMessage(message, origin),
      focus: () => frame.current?.focus(),
      size: () => frame.current && { width: frame.current.clientWidth, height: frame.current.clientHeight }
    }),
    [origin]
  )

  return (
    <iframe
      ref={frame}
      data-slot='stream-frame'
      title={title}
      src={url}
      allow={`${readsClipboard ? 'clipboard-read; ' : ''}fullscreen; autoplay`}
      referrerPolicy='no-referrer'
      className='block size-full border-0'
    />
  )
}
