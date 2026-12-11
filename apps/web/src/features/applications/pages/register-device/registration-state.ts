import type { ExternalTcpCheck, ExternalUsbCandidate } from '@/shared/contracts/external-device'

const defaultTcpPort = '5555'

type RegistrationTransport = 'usb' | 'tcp' | 'wireless'
type RegistrationPending = 'scan' | 'check' | 'allow' | 'register'

export type RegistrationState = {
  selection: RegistrationTransport
  address: string
  port: string
  addressError: string
  candidates?: ExternalUsbCandidate[]
  candidateId: string
  pending?: RegistrationPending
  pairingFeedback: string
  showPairedSummary: boolean
  scanError: string
  tcpCheck?: ExternalTcpCheck['status']
  tcpCheckError: string
  error: string
}

export type RegistrationAction =
  | { type: 'reset'; canConnect: boolean }
  | { type: 'choose-transport'; selection: RegistrationTransport }
  | { type: 'edit-endpoint'; address?: string; port?: string }
  | { type: 'invalid-endpoint' }
  | { type: 'paired'; host: string; port?: string }
  | { type: 'edit-paired-address' }
  | { type: 'select-candidate'; candidateId: string }
  | { type: 'start'; pending: RegistrationPending }
  | { type: 'checked'; status: ExternalTcpCheck['status'] }
  | { type: 'check-failed'; message: string }
  | { type: 'scanned'; candidates: ExternalUsbCandidate[] }
  | { type: 'scan-failed'; message: string }
  | { type: 'registered' }
  | { type: 'register-not-allowed' }
  | { type: 'register-failed'; message: string }

export const initialRegistrationState = (canConnect: boolean): RegistrationState => ({
  selection: canConnect ? 'wireless' : 'tcp',
  address: '',
  port: defaultTcpPort,
  addressError: '',
  candidateId: '',
  pairingFeedback: '',
  showPairedSummary: false,
  scanError: '',
  tcpCheckError: '',
  error: ''
})

const endpointCleared = { addressError: '', tcpCheck: undefined, tcpCheckError: '' }

function chooseTransport(state: RegistrationState, selection: RegistrationTransport): RegistrationState {
  if (selection === 'wireless') return { ...state, selection, pairingFeedback: '', error: '' }
  if (selection === 'tcp') return { ...state, selection, showPairedSummary: false, pairingFeedback: '', error: '' }
  return { ...state, selection, error: '' }
}

function start(state: RegistrationState, pending: RegistrationPending): RegistrationState {
  if (pending === 'scan') return { ...state, pending, scanError: '' }
  if (pending === 'register') return { ...state, pending, error: '' }
  if (pending === 'check') return { ...state, pending, tcpCheck: undefined, tcpCheckError: '' }
  return { ...state, pending, tcpCheckError: '' }
}

function pairedFeedback(host: string, port?: string) {
  if (port) return `Paired with ${host}:${port}.`
  return `Paired with ${host}. Enter the connection port on the main Wireless debugging screen.`
}

export function registrationReducer(state: RegistrationState, action: RegistrationAction): RegistrationState {
  switch (action.type) {
    case 'reset':
      return initialRegistrationState(action.canConnect)
    case 'choose-transport':
      return chooseTransport(state, action.selection)
    case 'edit-endpoint':
      return {
        ...state,
        address: action.address ?? state.address,
        port: action.port ?? state.port,
        ...endpointCleared
      }
    case 'invalid-endpoint':
      return { ...state, addressError: 'Enter an IPv4 address and a port from 1 to 65535.' }
    case 'paired':
      return {
        ...state,
        ...endpointCleared,
        address: action.host,
        port: action.port ?? '',
        error: '',
        selection: 'tcp',
        showPairedSummary: Boolean(action.port),
        pairingFeedback: pairedFeedback(action.host, action.port)
      }
    case 'edit-paired-address':
      return { ...state, showPairedSummary: false, pairingFeedback: '' }
    case 'select-candidate':
      return { ...state, candidateId: action.candidateId }
    case 'start':
      return start(state, action.pending)
    case 'checked':
      return { ...state, pending: undefined, tcpCheck: action.status }
    case 'check-failed':
      return { ...state, pending: undefined, tcpCheckError: action.message }
    case 'scanned':
      return { ...state, pending: undefined, candidates: action.candidates, candidateId: '' }
    case 'scan-failed':
      return { ...state, pending: undefined, scanError: action.message }
    case 'registered':
      return { ...state, pending: undefined, candidateId: '', candidates: undefined }
    case 'register-not-allowed':
      return { ...state, pending: undefined, showPairedSummary: false, tcpCheck: 'not_allowed' }
    case 'register-failed':
      return { ...state, pending: undefined, error: action.message }
  }
}

/** The transport the form submits: USB only when enrollment is allowed, otherwise TCP. */
export const registrationTransport = (state: RegistrationState, canEnrollUsb: boolean) =>
  state.selection === 'usb' && canEnrollUsb ? 'usb' : 'tcp'

export const registrationEndpoint = (state: RegistrationState) => `${state.address.trim()}:${state.port.trim()}`
