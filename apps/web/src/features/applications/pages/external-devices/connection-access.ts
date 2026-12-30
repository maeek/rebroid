import type { ExternalDevice } from '@/shared/contracts/external-device'

/** What an account may do with an external device, and whether the feature is on. */
export type ConnectionPermissions = {
  enabled: boolean
  canEnroll: boolean
  canConnect: boolean
  rememberDevices: boolean
  ownedByCurrentUser: boolean
}

/** Where the connection of a device stands, and which of its actions this account is offered. */
export const connectionAccess = (
  device: ExternalDevice,
  { enabled, canEnroll, canConnect, rememberDevices, ownedByCurrentUser }: ConnectionPermissions
) => {
  const { state, attemptId, attachmentId } = device.connection
  const ready = state === 'ready' && Boolean(attachmentId)
  const disconnected = state === 'disconnected' || state === 'offline'
  const verifying = state === 'awaiting_verification'
  const attempted = Boolean(attemptId)
  const mayCheck = enabled && (canEnroll || canConnect)
  const mayEnroll = enabled && canEnroll
  const canRemember = mayEnroll && rememberDevices
  return {
    ready,
    disconnected,
    verifying,
    canOpen: canConnect && ownedByCurrentUser,
    canCheck: mayCheck && (ready || (attempted && (verifying || disconnected))),
    /** Android or the host still has to answer, so checking again is the next step. */
    checksNext: mayCheck && attempted && !disconnected && !verifying && !ready,
    verifiesByCode: mayEnroll && verifying && attempted && device.transport === 'tcp',
    verifiesByUsb: mayEnroll && verifying && device.transport === 'usb',
    awaitsApproval: mayEnroll && state === 'awaiting_android_approval',
    canRemember,
    // Only the owner decides whether workflows may connect a remembered device without them.
    canAllowWorkflows: canRemember && ownedByCurrentUser && canConnect
  }
}

export type ConnectionAccess = ReturnType<typeof connectionAccess>
