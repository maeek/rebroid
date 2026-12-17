import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  viewerTransport,
  viewerTransports,
  type ViewerTransport,
} from '@rebroid/core/android/viewer-control';
import { AndroidContainerSecuritySettingsDto } from './android-container-security-settings.dto';
import { AndroidRenderingSettingsDto } from './android-rendering-settings.dto';

export class OptionalServiceSettingsDto {
  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    example: 'http://ocr-sidecar:4300',
    description:
      'Service endpoint. HTTP(S) URL for HTTP sidecars; socket path for local agent integrations.',
  })
  @IsOptional()
  @IsString()
  endpoint!: string | null;

  @ApiProperty({ example: 15000, minimum: 100, maximum: 120000 })
  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(120000)
  timeoutMs!: number;
}

export class OcrServiceSettingsDto extends OptionalServiceSettingsDto {
  @ApiProperty({ example: 1600, minimum: 320, maximum: 4096 })
  @Type(() => Number)
  @IsInt()
  @Min(320)
  @Max(4096)
  maxImageDimension!: number;

  @ApiProperty({ example: 0.4, minimum: 0, maximum: 1 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  minConfidence!: number;

  @ApiProperty({ example: 'en' })
  @IsString()
  language!: string;
}

export class OptionalServicesSettingsDto {
  @ApiProperty({ type: OcrServiceSettingsDto })
  @Type(() => OcrServiceSettingsDto)
  @IsObject()
  @ValidateNested()
  ocr!: OcrServiceSettingsDto;

  @ApiProperty({ type: OptionalServiceSettingsDto })
  @Type(() => OptionalServiceSettingsDto)
  @IsObject()
  @ValidateNested()
  firewall!: OptionalServiceSettingsDto;
}

export class OrchestratorSettingsDto {
  @ApiProperty({ type: AndroidRenderingSettingsDto })
  androidRendering!: AndroidRenderingSettingsDto;

  @ApiProperty({ type: AndroidContainerSecuritySettingsDto })
  androidContainerSecurity!: AndroidContainerSecuritySettingsDto;

  @ApiProperty({ example: 'redroid/redroid:14.0.0-latest' })
  @IsString()
  @MinLength(3)
  defaultContainerImage!: string;

  @ApiProperty({
    type: String,
    example: 'registry.internal.example:5000',
    nullable: true,
    required: false,
    description:
      'Optional registry prefix applied to image names without an explicit registry host.',
  })
  @IsOptional()
  @IsString()
  dockerImageRegistry!: string | null;

  @ApiProperty({
    enum: viewerTransports,
    default: viewerTransport.WebRTC,
  })
  @IsIn(viewerTransports)
  defaultScrcpyTransport!: ViewerTransport;

  @ApiProperty({
    example: 900,
    minimum: -1,
    maximum: 86400,
    description: 'Use -1 to keep sessions running until manually stopped.',
  })
  @Type(() => Number)
  @IsInt()
  @Min(-1)
  @Max(86400)
  defaultInactivityTimeoutSeconds!: number;

  @ApiProperty({
    default: false,
    description:
      'Remove the stopped app container, its anonymous volumes, and its managed network.',
  })
  @IsBoolean()
  removeRuntimeOnStop!: boolean;

  @ApiProperty({ example: 512, minimum: 1, maximum: 512 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(512)
  maxApkUploadSizeMb!: number;

  @ApiProperty({ type: OptionalServicesSettingsDto })
  @Type(() => OptionalServicesSettingsDto)
  @IsObject()
  services!: OptionalServicesSettingsDto;
}
