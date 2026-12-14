import type { EgressGateway } from '@/shared/contracts/egress-gateways'

/** States the orchestrator refuses to test; their reason already says what to do instead. */
const untestableStates = new Set<EgressGateway['state']>(['container-stopped', 'setup-required', 'failed'])

export const canTestGateway = (gateway: EgressGateway) => !untestableStates.has(gateway.state)

/** The orchestrator refuses to delete a gateway while devices use it. */
export const canDeleteGateway = (gateway: EgressGateway) => gateway.deviceCount === 0

export type EgressGatewayBulkConfirmation = {
  kind: 'delete' | 'rebuild'
  gateways: EgressGateway[]
  /** Selected gateways the action leaves alone, said in the confirmation. */
  skipped: number
}

const selectedGateways = (count: number) => (count === 1 ? '1 selected gateway is' : `${count} selected gateways are`)

const itIsOrTheyAre = (count: number) => (count === 1 ? 'it is' : 'they are')

export const bulkConfirmationText = ({ kind, gateways, skipped }: EgressGatewayBulkConfirmation) => {
  const count = gateways.length
  const target = count === 1 ? gateways[0].name : `${count} gateways`
  if (kind === 'delete')
    return {
      title: `Delete ${target}?`,
      description:
        "Rebroid removes each gateway's egress network and the router it added to the container. " +
        'The containers themselves keep running.' +
        (skipped > 0
          ? ` ${selectedGateways(skipped)} still used by devices, so ${itIsOrTheyAre(skipped)} not deleted. ` +
            'Set those devices to Direct or another gateway first.'
          : ''),
      confirmLabel: count === 1 ? 'Delete gateway' : 'Delete gateways',
      pendingLabel: 'Deleting…',
      listLabel: 'Gateways to delete'
    }
  return {
    title: `Rebuild ${target}?`,
    description:
      'For each gateway, Rebroid removes the egress adapter, recreates its network if its settings are wrong, ' +
      'attaches the VPN container again and starts a new adapter. Devices on these gateways lose internet for a ' +
      'moment. Rebroid does not restart a VPN container here: a gateway that needs a restart stays selected, so you ' +
      'can rebuild it on its own.',
    confirmLabel: count === 1 ? 'Rebuild gateway' : 'Rebuild gateways',
    pendingLabel: 'Rebuilding…',
    listLabel: 'Gateways to rebuild'
  }
}

/** Why bulk Test leaves some selected gateways out, for the action's tooltip. */
export const skippedTestTitle = (skipped: number) =>
  skipped > 0
    ? `${selectedGateways(skipped)} stopped, failed or waiting on setup, so ${itIsOrTheyAre(skipped)} not tested`
    : undefined

/** Why bulk Delete leaves some selected gateways out, for the action's tooltip. */
export const skippedDeleteTitle = (skipped: number) =>
  skipped > 0
    ? `${selectedGateways(skipped)} still used by devices, so ${itIsOrTheyAre(skipped)} not deleted`
    : undefined
