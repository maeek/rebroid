/**
 * What a page gives a client component for a read: its value when it was there in time, else the read itself, which
 * goes on while the rest of the page is already in use. See `useStreamed`.
 *
 * Tell the two apart by `pending`, never by `value`: React leaves a key out whose value is undefined, so
 * `{ value: undefined }` reaches the browser as `{}`.
 */
export type Streamed<T> = { value: T } | { pending: Promise<T> }

/** Why a page of the orchestrator shows no data. */
export type PageReadFailure = {
  kind: 'unavailable' | 'missing' | 'turned-off'
  requestId?: string
  /** The orchestrator answered, but Docker or Podman did not. */
  engineUnavailable?: boolean
}

export type PageRead<T> = { ok: true; data: T } | { ok: false; failure: PageReadFailure }
