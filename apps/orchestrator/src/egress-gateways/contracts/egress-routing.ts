import { BadRequestException } from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';
import type { FeatureFlagKey } from '../../feature-flags/feature-flag.registry';

/** Routing a device through a gateway needs both: the firewall installs the route. */
const egressRoutingFeatures = [
  'feature.firewall',
  'feature.egress-gateways',
] as const satisfies readonly FeatureFlagKey[];

/** Throws the feature error when a device cannot be routed through a gateway now. */
export const assertEgressRoutingEnabled = (features: {
  assertEnabled(key: FeatureFlagKey): void;
}) => {
  for (const key of egressRoutingFeatures) features.assertEnabled(key);
};

export const isEgressRoutingEnabled = (features: {
  isEnabled(key: FeatureFlagKey): boolean;
}) => egressRoutingFeatures.every((key) => features.isEnabled(key));

/** The request names a gateway that does not exist. */
export const unknownEgressGatewayError = (field: string) =>
  new BadRequestException(
    errorBody('validation', 'Choose an existing egress gateway.', {
      statusCode: 400,
      fields: [field],
    }),
  );
