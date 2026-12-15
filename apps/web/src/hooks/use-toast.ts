'use client'

import * as React from 'react'
import { Toast as ToastPrimitives } from '@base-ui/react/toast'
import { failureToastFields, type ErrorTranslator } from '@/lib/error-utils'
import { recordNotification } from '@/shared/model/notifications/notification-inbox'

type ToastVariant = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

type ToastAction = {
  label: string
  onClick: () => void
}

type ToastData = {
  variant?: ToastVariant
  detail?: string
  requestId?: string
  errorCode?: string
}

type ToastInput = {
  id?: string
  title?: React.ReactNode
  description?: React.ReactNode
  /** A second line under the description, such as the server's message under a failure's translated kind. */
  detail?: string
  variant?: ToastVariant
  type?: ToastVariant
  /** Milliseconds before the toast closes; 0 keeps it open. Errors stay open by default. */
  timeout?: number
  priority?: 'low' | 'high'
  /** One follow-up for the notice, such as "View run" or "Retry". The toast closes after it runs. */
  action?: ToastAction
  /** Keep a copy in the notification inbox. Defaults to true for errors and warnings. */
  record?: boolean
  /** Support reference for a failure, shown in the toast's details disclosure. */
  requestId?: string
  /** The failure's error code, shown in the toast's details disclosure. */
  errorCode?: string
  data?: ToastData
  onClose?: () => void
  onRemove?: () => void
}

const TOAST_LIMIT = 5
const TOAST_TIMEOUT = 5000
const TOAST_ACTION_TIMEOUT = 8000

const toastManager = ToastPrimitives.createToastManager<ToastData>()

const resolveVariant = (props: ToastInput): ToastVariant =>
  props.variant ?? props.data?.variant ?? props.type ?? 'neutral'

const resolveTimeout = (props: ToastInput, variant: ToastVariant) => {
  if (props.timeout !== undefined) return props.timeout
  if (variant === 'danger') return 0
  return props.action ? TOAST_ACTION_TIMEOUT : TOAST_TIMEOUT
}

function normalizeToastOptions(props: ToastInput, close: () => void) {
  const variant = resolveVariant(props)
  const action = props.action

  return {
    title: props.title,
    description: props.description,
    type: variant,
    timeout: resolveTimeout(props, variant),
    priority: props.priority,
    actionProps: action
      ? {
          children: action.label,
          onClick: () => {
            action.onClick()
            close()
          }
        }
      : undefined,
    data: {
      ...props.data,
      ...(props.detail && { detail: props.detail }),
      ...(props.requestId && { requestId: props.requestId }),
      ...(props.errorCode && { errorCode: props.errorCode }),
      variant
    },
    onClose: props.onClose,
    onRemove: props.onRemove
  }
}

const textOf = (node: React.ReactNode) =>
  typeof node === 'string' || typeof node === 'number' ? String(node) : undefined

const recordToast = (props: ToastInput) => {
  const variant = resolveVariant(props)
  if (!(props.record ?? (variant === 'danger' || variant === 'warning'))) return
  const description = [textOf(props.description), props.detail].filter(Boolean).join(' ') || undefined
  const title = textOf(props.title) ?? description
  if (!title) return
  recordNotification({
    title,
    description: textOf(props.title) ? description : undefined,
    tone: variant
  })
}

function toast({ ...props }: ToastInput) {
  let id = ''
  const dismiss = () => toastManager.close(id)
  const options = normalizeToastOptions(props, dismiss)
  id = toastManager.add({
    ...options,
    id:
      props.id ??
      (typeof props.title === 'string' && (props.description === undefined || typeof props.description === 'string')
        ? `notice:${JSON.stringify([options.type, props.title, props.description ?? ''])}`
        : undefined)
  })
  recordToast(props)

  const update = (innerProps: ToastInput) => {
    toastManager.update(id, normalizeToastOptions(innerProps, dismiss))
    if (resolveVariant(innerProps) !== resolveVariant(props)) recordToast(innerProps)
  }

  return {
    id,
    dismiss,
    update
  }
}

function useToast() {
  const manager = ToastPrimitives.useToastManager<ToastData>()

  return {
    toasts: manager.toasts,
    toast,
    dismiss: manager.close
  }
}

/** Shows a failure: the outcome as the title, the reason below, the reference on demand. */
const toastFailure = (
  t: ErrorTranslator,
  title: string,
  error: unknown,
  options: Omit<ToastInput, 'title' | 'description' | 'detail'> = {}
) => toast({ title, ...failureToastFields(t, error), variant: 'danger', ...options })

export { TOAST_LIMIT, toastFailure, toastManager, useToast, toast }
