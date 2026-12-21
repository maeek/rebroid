import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import {
  OCR_SERVICE_SETTINGS,
  type OcrServiceSettingsReader,
} from '../settings/contracts/settings-ports';

/** Reports whether the OCR sidecar URL is configured. Whether it answers is the OCR health probe's job. */
@Injectable()
export class OcrFeatureSupportService implements OnModuleInit, OnModuleDestroy {
  private unregister?: () => void;

  constructor(
    private readonly features: FeatureFlagsService,
    @Inject(OCR_SERVICE_SETTINGS)
    private readonly settings: OcrServiceSettingsReader,
  ) {}

  onModuleInit() {
    this.unregister = this.features.registerSupportProbe({
      features: ['feature.ocr'],
      probe: async () =>
        (await this.settings.readOcrServiceSettings()).endpoint?.trim()
          ? { status: 'available', message: 'OCR URL configured.' }
          : {
              status: 'not_configured',
              message: 'OCR URL not configured. Set OCR_SIDECAR_BASE_URL.',
            },
    });
  }

  onModuleDestroy() {
    this.unregister?.();
  }
}
