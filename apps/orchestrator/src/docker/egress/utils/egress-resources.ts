export const managedLabel = 'com.rebroid.managed';
export const componentLabel = 'com.rebroid.component';
export const resourcePrefixLabel = 'com.rebroid.resource-prefix';
export const egressGatewayIdLabel = 'com.rebroid.egress-gateway-id';

/** The gateway id's first 12 letters and digits, for resource names. */
export const egressGatewayShortId = (gatewayId: string) => {
  const short = gatewayId
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 12)
    .toLowerCase();
  if (!short) throw new Error('Egress gateway id is empty.');
  return short;
};

/** The egress network of a gateway, under the host's resource prefix. */
export const egressNetworkNameFor = (
  resourcePrefix: string,
  gatewayId: string,
) => `${resourcePrefix}-egress-${egressGatewayShortId(gatewayId)}`;

const rebroidServiceImage =
  /(^|\/)rebroid\/(app|display-sidecar|ocr-sidecar|egress-adapter|gapps-patcher|host-agent)(:|@|$)/;

/** Images of Rebroid's own services, which are never egress gateways. */
export const isRebroidServiceImage = (image: string) =>
  rebroidServiceImage.test(image);
