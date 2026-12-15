'use client'

import { useReducer, useRef } from 'react'
import { isExternalAdbTcpEndpoint } from '@rebroid/core/android/android-device'
import { useTranslations } from 'next-intl'
import { getBff, sendBff } from '@/lib/http/bff'
import { allowExternalDeviceAddressAction } from '@/server/orchestrator/external-devices/broker-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { isApplicationId } from '@/shared/model/application-id'
import {
  initialRegistrationState,
  registrationEndpoint,
  registrationReducer,
  registrationTransport
} from './registration-state'
import type { ExternalDevice, ExternalTcpCheck, ExternalUsbCandidate } from '@/shared/contracts/external-device'

const messageOf = (cause: unknown, fallback: string) => (cause instanceof Error ? cause.message : fallback)

/** State and requests of the external device registration form. */
export function useExternalDeviceRegistration({
  canConnect,
  canEnrollUsb,
  onRegistered
}: {
  canConnect: boolean
  canEnrollUsb: boolean
  onRegistered: (device: ExternalDevice) => void
}) {
  const t = useTranslations('applications.registerDevice.errors')
  const [state, dispatch] = useReducer(registrationReducer, canConnect, initialRegistrationState)
  const addressInput = useRef<HTMLInputElement>(null)
  const transport = registrationTransport(state, canEnrollUsb)
  const wirelessOpen = state.selection === 'wireless' && canConnect
  const endpoint = registrationEndpoint(state)
  const { pending } = state

  const validateTcpEndpoint = () => {
    if (isExternalAdbTcpEndpoint(endpoint)) return true
    dispatch({ type: 'invalid-endpoint' })
    addressInput.current?.focus()
    return false
  }

  const checkTcp = async (allow = false) => {
    if (pending || !validateTcpEndpoint()) return
    dispatch({ type: 'start', pending: allow ? 'allow' : 'check' })
    try {
      if (allow) unwrapActionResult(await allowExternalDeviceAddressAction(endpoint))
      const result = await sendBff<ExternalTcpCheck>(`${externalDeviceBffPath}/tcp-check`, { endpoint })
      dispatch({ type: 'checked', status: result.status })
    } catch (cause) {
      dispatch({ type: 'check-failed', message: messageOf(cause, t('checkFailed')) })
    }
  }

  const scan = async () => {
    if (pending) return
    dispatch({ type: 'start', pending: 'scan' })
    try {
      const candidates = await getBff<ExternalUsbCandidate[]>(`${externalDeviceBffPath}/candidates`)
      dispatch({ type: 'scanned', candidates })
    } catch (cause) {
      dispatch({ type: 'scan-failed', message: messageOf(cause, t('scanFailed')) })
    }
  }

  const register = async (form: HTMLFormElement) => {
    if (pending || wirelessOpen || (transport === 'usb' && !state.candidateId)) return
    if (transport === 'tcp' && !validateTcpEndpoint()) return
    dispatch({ type: 'start', pending: 'register' })
    const values = new FormData(form)
    try {
      const device = await sendBff<ExternalDevice>(externalDeviceBffPath, {
        name: values.get('name'),
        transport,
        ...(transport === 'usb' ? { candidateId: state.candidateId } : { endpoint })
      })
      if (device.kind !== 'external' || !isApplicationId(device.id)) throw new Error(t('registrationUnconfirmed'))
      onRegistered(device)
      form.reset()
      dispatch({ type: 'registered' })
    } catch (cause) {
      if (cause instanceof ActionResultError && cause.failure.code === 'external_endpoint_not_allowed')
        dispatch({ type: 'register-not-allowed' })
      else dispatch({ type: 'register-failed', message: messageOf(cause, t('registerFailed')) })
    }
  }

  const blocked = state.tcpCheck === 'not_allowed' || state.tcpCheck === 'network_blocked'
  return {
    state,
    dispatch,
    addressInput,
    transport,
    wirelessOpen,
    busy: Boolean(pending),
    canSubmit:
      !pending && !(transport === 'tcp' && (wirelessOpen || blocked)) && !(transport === 'usb' && !state.candidateId),
    checkTcp,
    scan,
    register,
    reset: () => dispatch({ type: 'reset', canConnect })
  }
}

export type ExternalDeviceRegistration = ReturnType<typeof useExternalDeviceRegistration>
