import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  featureSupportStatuses,
  type FeatureSupportStatus,
} from '../contracts/feature-support-probe';
import {
  featureFlagKeys,
  featureOwners,
  type FeatureFlagDefinition,
  type FeatureDisablePolicy,
  type FeatureFlagControl,
  type FeatureFlagKey,
} from '../feature-flag.registry';

export class FeatureSupportDto {
  @ApiProperty({ enum: featureSupportStatuses, example: 'available' })
  status!: FeatureSupportStatus;

  @ApiProperty({ example: 'Docker engine answers.' })
  message!: string;
}

export class FeatureFlagStateDto {
  @ApiProperty({ enum: featureFlagKeys, example: 'feature.ocr' })
  key!: FeatureFlagKey;

  @ApiProperty({ enum: featureOwners })
  owner!: FeatureFlagDefinition['owner'];

  @ApiProperty({ example: 3, minimum: 0 })
  revision!: number;

  @ApiProperty({ example: 'OCR-backed automation perception.' })
  description!: string;

  @ApiProperty({ enum: ['runtime', 'deployment'] })
  control!: FeatureFlagControl;

  @ApiProperty({ example: true })
  mutable!: boolean;

  @ApiProperty({ example: true })
  enabled!: boolean;

  @ApiProperty({ example: true })
  supported!: boolean;

  @ApiProperty({ type: FeatureSupportDto })
  support!: FeatureSupportDto;

  @ApiProperty({ example: true })
  effective!: boolean;

  @ApiProperty({ enum: ['applied', 'pending', 'restart_required', 'failed'] })
  syncStatus!: 'applied' | 'pending' | 'restart_required' | 'failed';

  @ApiProperty({
    nullable: true,
    type: String,
    description:
      'The error code of the step that failed when syncStatus is failed.',
  })
  syncErrorCode!: string | null;

  @ApiProperty({
    enum: ['block_new', 'drain_active', 'stop_active', 'restart_required'],
  })
  disablePolicy!: FeatureDisablePolicy;

  @ApiProperty({ enum: ['permanent', 'rollout'] })
  lifecycle!: 'permanent' | 'rollout';

  @ApiProperty({ nullable: true, type: String })
  removalCondition!: string | null;

  @ApiProperty({ enum: featureFlagKeys, isArray: true })
  dependencies!: readonly FeatureFlagKey[];

  @ApiProperty({ enum: featureFlagKeys, isArray: true })
  conflicts!: readonly FeatureFlagKey[];
}

export class FeatureFlagManifestDto {
  @ApiProperty({ example: 3, minimum: 0 })
  revision!: number;

  @ApiProperty({ type: FeatureFlagStateDto, isArray: true })
  features!: FeatureFlagStateDto[];
}

class FeatureFlagChangeDto {
  @ApiProperty({ enum: featureFlagKeys, example: 'feature.ocr' })
  @IsString()
  @IsIn(featureFlagKeys)
  key!: FeatureFlagKey;

  @ApiProperty({ example: false })
  @IsBoolean()
  enabled!: boolean;
}

export class UpdateFeatureFlagsDto {
  @ApiProperty({ example: 3, minimum: 0, maximum: Number.MAX_SAFE_INTEGER })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  revision!: number;

  @ApiProperty({ type: FeatureFlagChangeDto, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(featureFlagKeys.length)
  @ValidateNested({ each: true })
  @Type(() => FeatureFlagChangeDto)
  changes!: FeatureFlagChangeDto[];
}

export class ResetFeatureFlagsDto {
  @ApiProperty({ example: 3, minimum: 0, maximum: Number.MAX_SAFE_INTEGER })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  revision!: number;
}

export class FeatureDisableImpactRequestDto {
  @ApiProperty({ type: FeatureFlagChangeDto, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(featureFlagKeys.length)
  @ValidateNested({ each: true })
  @Type(() => FeatureFlagChangeDto)
  changes!: FeatureFlagChangeDto[];
}

export class FeatureShutdownImpactItemDto {
  @ApiProperty({ enum: ['managed-device', 'external-device'] })
  kind!: 'managed-device' | 'external-device';

  @ApiProperty({ example: 2, minimum: 0 })
  count!: number;
}

export class FeatureShutdownImpactDto {
  @ApiProperty({ enum: featureFlagKeys, example: 'feature.android' })
  feature!: FeatureFlagKey;

  @ApiProperty({ type: FeatureShutdownImpactItemDto, isArray: true })
  items!: FeatureShutdownImpactItemDto[];
}

export class FeatureDisableImpactDto {
  @ApiProperty({ example: 3, minimum: 0 })
  revision!: number;

  @ApiProperty({
    enum: featureFlagKeys,
    isArray: true,
    description:
      'Every feature the changes turn off, including the features that need them.',
  })
  features!: FeatureFlagKey[];

  @ApiProperty({ type: FeatureShutdownImpactDto, isArray: true })
  impacts!: FeatureShutdownImpactDto[];
}

const usageSetupOptionIds = [
  'android',
  'docker',
  'virtual-machines',
] as const;
export type UsageSetupOptionId = (typeof usageSetupOptionIds)[number];

export class UsageSetupOptionDto {
  @ApiProperty({ enum: usageSetupOptionIds })
  id!: UsageSetupOptionId;

  @ApiProperty({ enum: featureFlagKeys, isArray: true })
  flags!: FeatureFlagKey[];

  @ApiProperty({ type: FeatureSupportDto })
  support!: FeatureSupportDto;

  @ApiProperty({ example: true })
  selectable!: boolean;

  @ApiProperty({
    example: true,
    description: 'Whether the option is on now: the pre-selection.',
  })
  selected!: boolean;

  @ApiProperty({ enum: usageSetupOptionIds, isArray: true })
  requires!: UsageSetupOptionId[];
}

export class UsageSetupDto {
  @ApiProperty({ enum: ['pending', 'done'] })
  status!: 'pending' | 'done';

  @ApiProperty({ example: 0, minimum: 0 })
  revision!: number;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  completedAt!: string | null;

  @ApiProperty({ nullable: true, type: String })
  completedBy!: string | null;

  @ApiProperty({ type: UsageSetupOptionDto, isArray: true })
  options!: UsageSetupOptionDto[];
}

export class ApplyUsageSetupDto {
  @ApiProperty({ example: 0, minimum: 0, maximum: Number.MAX_SAFE_INTEGER })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  revision!: number;

  @ApiProperty({ enum: usageSetupOptionIds, isArray: true })
  @IsArray()
  @ArrayMaxSize(usageSetupOptionIds.length)
  @IsIn(usageSetupOptionIds, { each: true })
  selection!: UsageSetupOptionId[];

  @ApiProperty({
    required: false,
    description: 'The account that finished the setup, for the record.',
    maxLength: 200,
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  completedBy?: string;
}
