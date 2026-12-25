import {
  ConflictException,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { errorBody } from '../common/errors/error-body';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { EgressGatewayDevicesService } from './services/egress-gateway-devices.service';

/**
 * Refuses to turn off egress gateways, or the firewall that enforces them, while a device is routed through a
 * gateway, or a pending run restore would route one back: its traffic would otherwise leave directly.
 */
@Injectable()
export class EgressGatewaysFeatureBlocker
  implements OnModuleInit, OnModuleDestroy
{
  private unregister?: () => void;

  constructor(
    private readonly features: FeatureFlagsService,
    private readonly devices: EgressGatewayDevicesService,
  ) {}

  onModuleInit() {
    this.unregister = this.features.registerDisableBlocker({
      features: ['feature.egress-gateways', 'feature.firewall'],
      assertCanDisable: () => this.assertNoRoutedDevices(),
    });
  }

  onModuleDestroy() {
    this.unregister?.();
  }

  private async assertNoRoutedDevices() {
    const devices = await this.devices.listUsing();
    if (!devices.length) return;
    throw new ConflictException(
      errorBody(
        'egress_gateways_in_use',
        `These still use an egress gateway. Set devices to Direct and stop containers first: ${devices.map(({ name }) => name).join(', ')}.`,
        { statusCode: 409, details: { devices } },
      ),
    );
  }
}
