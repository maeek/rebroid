/** Rebroid does not supervise the gateway, for example while egress gateways are off. */
export class EgressGatewayNotSupervisedError extends Error {
  constructor(id: string) {
    super(`Rebroid does not supervise egress gateway ${id} now.`);
    this.name = 'EgressGatewayNotSupervisedError';
  }
}

/** The VPN container is missing, so there is nothing to attach. */
export class EgressGatewayContainerMissingError extends Error {
  constructor(readonly containerName: string) {
    super(
      `No container named ${containerName} exists. Start it, or edit this gateway to choose another container.`,
    );
    this.name = 'EgressGatewayContainerMissingError';
  }
}
