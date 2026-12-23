import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import {
  type ApplyUsageSetup,
  applyUsageSetupSchema,
  type FeatureDisableImpactRequest,
  featureDisableImpactRequestSchema,
  featureDisableImpactSchema,
  featureFlagManifestSchema,
  type ResetFeatureFlags,
  resetFeatureFlagsSchema,
  type UpdateFeatureFlags,
  updateFeatureFlagsSchema,
  usageSetupSchema,
} from '@rebroid/core/contracts/feature-flags';
import { featureFlagKeys } from './feature-flag.registry';
import { FeatureFlagsService } from './feature-flags.service';

@ApiTags('features')
@Controller('features')
export class FeatureFlagsController {
  constructor(private readonly features: FeatureFlagsService) {}

  @Get()
  @ApiOkResponse({ standardSchema: featureFlagManifestSchema })
  getManifest() {
    return this.features.getManifest();
  }

  @Patch()
  @ApiOkResponse({ standardSchema: featureFlagManifestSchema })
  update(@Body({ schema: updateFeatureFlagsSchema }) dto: UpdateFeatureFlags) {
    return this.features.update(dto);
  }

  @Post('reset')
  @ApiOkResponse({ standardSchema: featureFlagManifestSchema })
  reset(@Body({ schema: resetFeatureFlagsSchema }) dto: ResetFeatureFlags) {
    return this.features.reset(dto.revision);
  }

  /** Checks what the deployment provides for each feature again. */
  @Post('support/refresh')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: featureFlagManifestSchema })
  refreshSupport() {
    return this.features.refreshSupport();
  }

  /** What turning these features off would also turn off, stop and detach. */
  @Post('impact')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: featureDisableImpactSchema })
  previewDisableImpact(
    @Body({ schema: featureDisableImpactRequestSchema })
    dto: FeatureDisableImpactRequest,
  ) {
    return this.features.previewDisableImpact(dto.changes);
  }

  /** Runs a feature's failed teardown again. */
  @Post(':key/synchronization/retry')
  @HttpCode(200)
  @ApiParam({ name: 'key', enum: featureFlagKeys })
  @ApiOkResponse({ standardSchema: featureFlagManifestSchema })
  retrySynchronization(@Param('key') key: string) {
    return this.features.retrySynchronization(key);
  }

  @Get('usage-setup')
  @ApiOkResponse({ standardSchema: usageSetupSchema })
  getUsageSetup() {
    return this.features.getUsageSetup();
  }

  @Post('usage-setup')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: featureFlagManifestSchema })
  applyUsageSetup(
    @Body({ schema: applyUsageSetupSchema }) dto: ApplyUsageSetup,
  ) {
    return this.features.applyUsageSetup(dto);
  }
}
