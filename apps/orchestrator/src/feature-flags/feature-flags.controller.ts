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
  ApplyUsageSetupDto,
  FeatureDisableImpactDto,
  FeatureDisableImpactRequestDto,
  FeatureFlagManifestDto,
  ResetFeatureFlagsDto,
  UpdateFeatureFlagsDto,
  UsageSetupDto,
} from './dto/feature-flags.dto';
import { featureFlagKeys } from './feature-flag.registry';
import { FeatureFlagsService } from './feature-flags.service';

@ApiTags('features')
@Controller('features')
export class FeatureFlagsController {
  constructor(private readonly features: FeatureFlagsService) {}

  @Get()
  @ApiOkResponse({ type: FeatureFlagManifestDto })
  getManifest() {
    return this.features.getManifest();
  }

  @Patch()
  @ApiOkResponse({ type: FeatureFlagManifestDto })
  update(@Body() dto: UpdateFeatureFlagsDto) {
    return this.features.update(dto);
  }

  @Post('reset')
  @ApiOkResponse({ type: FeatureFlagManifestDto })
  reset(@Body() dto: ResetFeatureFlagsDto) {
    return this.features.reset(dto.revision);
  }

  /** Checks what the deployment provides for each feature again. */
  @Post('support/refresh')
  @HttpCode(200)
  @ApiOkResponse({ type: FeatureFlagManifestDto })
  refreshSupport() {
    return this.features.refreshSupport();
  }

  /** What turning these features off would also turn off, stop and detach. */
  @Post('impact')
  @HttpCode(200)
  @ApiOkResponse({ type: FeatureDisableImpactDto })
  previewDisableImpact(@Body() dto: FeatureDisableImpactRequestDto) {
    return this.features.previewDisableImpact(dto.changes);
  }

  /** Runs a feature's failed teardown again. */
  @Post(':key/synchronization/retry')
  @HttpCode(200)
  @ApiParam({ name: 'key', enum: featureFlagKeys })
  @ApiOkResponse({ type: FeatureFlagManifestDto })
  retrySynchronization(@Param('key') key: string) {
    return this.features.retrySynchronization(key);
  }

  @Get('usage-setup')
  @ApiOkResponse({ type: UsageSetupDto })
  getUsageSetup() {
    return this.features.getUsageSetup();
  }

  @Post('usage-setup')
  @HttpCode(200)
  @ApiOkResponse({ type: FeatureFlagManifestDto })
  applyUsageSetup(@Body() dto: ApplyUsageSetupDto) {
    return this.features.applyUsageSetup(dto);
  }
}
