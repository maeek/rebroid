import { encodePathSegment } from '../path-segment'

export const hostPath = (hostId: string) => `/virtual-machines/hosts/${encodePathSegment(hostId)}`

export const machinePath = (hostId: string, uuid: string) => `${hostPath(hostId)}/machines/${encodePathSegment(uuid)}`
