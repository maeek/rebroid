'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import type { ExternalDevice, ExternalVerificationInstructions } from '@/shared/contracts/external-device'
import type { ExternalDeviceVerificationProof } from '@rebroid/core/android/android-device'

/** One change to the connection. Each names what the device page may ask the server for. */
export type ConnectionRequest =
  | { action: 'refresh' | 'disconnect' | 'forget-trust' | 'forget' | 'instructions' }
  /** `first` is the code that is sent by itself, once for each attempt. */
  | { action: 'send-code'; first?: boolean }
  | { action: 'connect'; endpoint?: string }
  | { action: 'unattended-connect'; enabled: boolean }
  | { action: 'verify'; proof: ExternalDeviceVerificationProof; code?: string }

export type ConnectionAction = ConnectionRequest['action']

type Failure = { action: ConnectionAction; message?: string; requestId?: string }

const completeCode = /^\d{6}$/

/**
 * Changes the connection of an external device, one request at a time, and keeps what the page shows of it: what is
 * pending, what failed, and the code that a person types to verify a phone. The code is sent to the phone, and checked
 * once it is complete, by itself.
 */
export const useDeviceConnection = ({
  device,
  path,
  sendsCode,
  onChange,
  onVerified,
  onForget
}: {
  device: ExternalDevice
  path: string
  /** Whether this device is verified by a code on its screen now. */
  sendsCode: boolean
  onChange: (device: ExternalDevice) => void
  /** The person has proved they hold the device. */
  onVerified: (device: ExternalDevice) => void
  onForget: () => void
}) => {
  const t = useTranslations('applications.externalDevices')
  const tc = useTranslations('applications.externalDevices.connection')
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const { state, attemptId } = device.connection

  const [pending, setPending] = useState<ConnectionAction>()
  const [failure, setFailure] = useState<Failure>()
  const [verification, setVerification] = useState<ExternalVerificationInstructions>()
  const [delivery, setDelivery] = useState<'sent' | 'unconfirmed'>()
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState<string>()
  const codeInput = useRef<HTMLInputElement>(null)
  const sentForAttempt = useRef<string | null>(null)
  const submittedCode = useRef<string | null>(null)
  const busy = useRef(false)
  // Aborted on unmount: drops results meant for a section that a refresh has replaced.
  const lifetime = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    return () => controller.abort()
  }, [])

  const isSameAttempt = ({ connection }: ExternalDevice) =>
    connection.attemptId === attemptId && connection.state === state

  const change = (request: ConnectionRequest) => {
    if (request.action === 'send-code') {
      const body = { action: 'verify', attemptId, proof: 'phone_code' }
      if (!request.first) return sendBff<ExternalDevice>(path, body)
      // A route refresh can remount Verify while the first notification is in flight.
      return queryClient.fetchQuery({
        queryKey: ['external-device-code-delivery', device.id, attemptId],
        queryFn: () => sendBff<ExternalDevice>(path, body),
        staleTime: Infinity,
        gcTime: 120_000,
        retry: false,
        networkMode: 'always'
      })
    }
    if (request.action === 'verify') return sendBff<ExternalDevice>(path, { ...request, attemptId })
    return sendBff<ExternalDevice>(path, request)
  }

  const applyChange = ({ action }: ConnectionRequest, changed: ExternalDevice) => {
    const { connection } = changed
    const stayedOff = action === 'connect' && (connection.state === 'offline' || connection.state === 'disconnected')
    if (stayedOff) setFailure({ action })
    if (action === 'send-code') setDelivery('sent')
    if (connection.state === 'ready') setCode('')
    if (action === 'verify' && connection.state === 'ready') onVerified(changed)
    if (action !== 'refresh' || !isSameAttempt(changed)) setVerification(undefined)
    onChange(changed)
    return !stayedOff
  }

  const showFailure = async (request: ConnectionRequest, cause: unknown, signal: AbortSignal) => {
    const { action } = request
    const refusal = cause instanceof ActionResultError ? cause.failure : undefined
    const conflict = refusal?.status === 409
    if (conflict && (action === 'verify' || action === 'send-code')) {
      // The attempt may have expired while the user was reading the phone.
      const current = await sendBff<ExternalDevice>(path, { action: 'refresh' }, 'POST', signal).catch(() => undefined)
      if (signal.aborted) return
      if (current) {
        onChange(current)
        if (!isSameAttempt(current)) return
      }
    }
    // The reference is sent on its own below, so the text keeps only the kind of failure and its message.
    const summary = failureText.describe(cause, t('serviceFallback'))
    const message = summary.detail ?? summary.title ?? t('serviceFallback')
    if (action === 'send-code' && (conflict || !refusal)) {
      setDelivery('unconfirmed')
    } else if (action === 'verify' && request.code) {
      if (conflict) codeInput.current?.select()
      setCodeError(conflict ? tc('codeMismatch') : message)
    } else if (action === 'connect' || action === 'forget') {
      // A connection that failed stays on the page, and the dialog that forgets the device shows its own failure.
      setFailure({ action, message, requestId: refusal?.requestId })
    } else {
      toast({
        title: tc('actionFailedTitle'),
        description: message,
        requestId: refusal?.requestId,
        variant: 'danger'
      })
    }
  }

  /** Makes one change and returns whether it worked. Does nothing while another is under way. */
  const send = async (request: ConnectionRequest): Promise<boolean> => {
    if (busy.current) return false
    busy.current = true
    const { signal } = lifetime.current ?? new AbortController()
    if (request.action === 'verify' && request.code) setCodeError(undefined)
    setPending(request.action)
    setFailure(undefined)
    try {
      if (request.action === 'instructions') {
        setVerification(await sendBff<ExternalVerificationInstructions>(path, { action: 'instructions', attemptId }))
      } else if (request.action === 'forget') {
        await sendBff(path, { action: 'forget' })
        onForget()
      } else {
        const changed = await change(request)
        return !signal.aborted && applyChange(request, changed)
      }
      return true
    } catch (cause) {
      if (!signal.aborted) await showFailure(request, cause, signal)
      return false
    } finally {
      busy.current = false
      if (!signal.aborted) setPending(undefined)
    }
  }

  const sendFirstCode = useEffectEvent(() => {
    if (busy.current || sentForAttempt.current === attemptId) return
    sentForAttempt.current = attemptId
    if (document.activeElement === document.body) codeInput.current?.focus()
    void send({ action: 'send-code', first: true })
  })
  useEffect(() => {
    if (sendsCode && !pending) sendFirstCode()
  }, [sendsCode, attemptId, pending])

  const submitCompletedCode = useEffectEvent(() => {
    if (busy.current || submittedCode.current === code) return
    submittedCode.current = code
    void send({ action: 'verify', proof: 'phone_code', code })
  })
  useEffect(() => {
    if (sendsCode && !pending && completeCode.test(code)) submitCompletedCode()
  }, [sendsCode, pending, code])

  return {
    pending,
    failure,
    clearFailure: () => setFailure(undefined),
    verification,
    send,
    phoneCode: {
      input: codeInput,
      value: code,
      error: codeError,
      delivery,
      change: (next: string) => {
        if (next === code) return
        submittedCode.current = null
        setCode(next)
        setCodeError(undefined)
      },
      /** Checks a refused code again. */
      retry: () => {
        if (codeError && completeCode.test(code)) void send({ action: 'verify', proof: 'phone_code', code })
      }
    }
  }
}

export type DeviceConnection = ReturnType<typeof useDeviceConnection>
