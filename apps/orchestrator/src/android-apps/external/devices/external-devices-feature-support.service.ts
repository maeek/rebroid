import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';

/** Reports whether the ADB broker is configured. Whether it answers comes from the broker's own health. */
@Injectable()
export class ExternalDevicesFeatureSupportService
  implements OnModuleInit, OnModuleDestroy
{
  private unregister?: () => void;

  constructor(
    private readonly features: FeatureFlagsService,
    private readonly broker: ExternalAdbBrokerClient,
  ) {}

  onModuleInit() {
    this.unregister = this.features.registerSupportProbe({
      features: ['feature.external-devices'],
      probe: () =>
        Promise.resolve(
          this.broker.enabled
            ? { status: 'available', message: 'ADB broker configured.' }
            : {
                status: 'not_configured',
                message:
                  'ADB broker not configured. Set EXTERNAL_ADB_BROKER_URL and EXTERNAL_ADB_BROKER_SECRET.',
              },
        ),
    });
  }

  onModuleDestroy() {
    this.unregister?.();
  }
}
