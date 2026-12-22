import {
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import type { Network } from '@rebroid/core/virtual-machines/networks';
import { MACHINE_NAME_PATTERN } from '@rebroid/libvirt-adapter/contracts';
import {
  cpuModes,
  diskBuses,
  diskFormats,
  firmwares,
  nicModels,
  videoModels,
} from '../provisioning/machine-recipe';
import { osPresetIds } from '../provisioning/os-presets';
import { HostReadStatusDto } from './host-read-status.dto';
import { MachineActionResponseDto } from './machine-action.dto';
import { StoragePoolDto, VolumeDto } from './host-inventory.dto';

export class VolumeRefDto {
  @ApiProperty({ format: 'uuid' }) poolUuid!: string;
  @ApiProperty() volume!: string;
}

export class RecipeDiskDto {
  @ApiProperty({
    enum: ['new', 'clone', 'existing'],
    description:
      '`new`: an empty volume; `clone`: from another volume, copied or as a thin overlay (`linked`); `existing`: a volume as it is (not in templates).',
  })
  kind!: 'new' | 'clone' | 'existing';
  @ApiProperty({ format: 'uuid', description: 'The pool the disk lives in.' })
  poolUuid!: string;
  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'For `new`, and to grow a `clone`.',
  })
  sizeBytes?: number | null;
  @ApiPropertyOptional({ enum: diskFormats, description: 'For `new`.' })
  format?: string;
  @ApiPropertyOptional({
    type: VolumeRefDto,
    description: 'For `clone`: the volume to clone.',
  })
  from?: VolumeRefDto;
  @ApiPropertyOptional({
    enum: ['copy', 'linked'],
    description: 'For `clone`.',
  })
  mode?: 'copy' | 'linked';
  @ApiPropertyOptional({ description: 'For `existing`: the volume to use.' })
  volume?: string;
}

export class RecipeNetworkDto {
  @ApiProperty({ enum: ['network', 'bridge'] }) kind!: 'network' | 'bridge';
  @ApiProperty() name!: string;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'The card’s MAC address; libvirt picks one when unset.',
  })
  mac?: string | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'An IPv4 address the libvirt network hands to this machine by DHCP. Not in templates.',
  })
  fixedIp?: string | null;
}

/** The shape of a recipe, for the API description; the service reads it with `parseRecipe`. */
export class MachineRecipeDto {
  @ApiProperty({ enum: osPresetIds }) osPreset!: string;
  @ApiProperty() vcpus!: number;
  @ApiProperty() memoryMib!: number;
  @ApiProperty({ enum: firmwares }) firmware!: string;
  @ApiProperty() tpm!: boolean;
  @ApiProperty({ enum: cpuModes }) cpuMode!: string;
  @ApiProperty({ enum: diskBuses }) diskBus!: string;
  @ApiProperty({ enum: nicModels }) nicModel!: string;
  @ApiProperty({ enum: videoModels }) video!: string;
  @ApiProperty() sound!: boolean;
  @ApiProperty() guestAgent!: boolean;
  @ApiProperty({ enum: ['utc', 'localtime'] }) clock!: string;
  @ApiProperty() hyperv!: boolean;
  @ApiProperty({ type: RecipeDiskDto, nullable: true })
  disk!: RecipeDiskDto | null;
  @ApiProperty({ type: VolumeRefDto, nullable: true })
  cdrom!: VolumeRefDto | null;
  @ApiProperty({ type: RecipeNetworkDto, nullable: true })
  network!: RecipeNetworkDto | null;
  @ApiProperty() autostart!: boolean;
}

export class PreviewMachineXmlDto {
  @ApiProperty({ example: 'web-01' })
  @IsString()
  @Matches(MACHINE_NAME_PATTERN)
  name!: string;

  @ApiProperty({ type: MachineRecipeDto })
  @IsObject()
  recipe!: Record<string, unknown>;
}

export class MachineXmlPreviewDto {
  @ApiProperty() xml!: string;
}

export class CreateMachineDto extends PreviewMachineXmlDto {
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'What Rebroid calls the machine.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  displayName?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description:
      'The user who owns the machine; none leaves it to administrators.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  ownerUserId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description:
      'The domain XML to define instead of the recipe’s, as `preview` made it and an administrator edited it. It must keep the name; the UUID is replaced.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1_000_000)
  xml?: string | null;

  @ApiProperty({
    description: 'Whether to start the machine once it is created.',
  })
  @IsBoolean()
  start!: boolean;
}

export class CreateMachineFromTemplateDto {
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'What to call the machine; the template’s name when left out.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  displayName?: string | null;

  @ApiProperty({
    description: 'Whether to start the machine once it is created.',
  })
  @IsBoolean()
  start!: boolean;
}

export class CreateMachineResponseDto extends MachineActionResponseDto {
  @ApiProperty({
    enum: ['autostart'],
    isArray: true,
    description:
      'The steps after creating the machine that failed. The machine exists either way.',
  })
  incomplete!: 'autostart'[];
}

export class OsPresetHardwareDto {
  @ApiProperty() vcpus!: number;
  @ApiProperty() memoryMib!: number;
  @ApiProperty() diskGib!: number;
  @ApiProperty({ enum: firmwares }) firmware!: string;
  @ApiProperty() tpm!: boolean;
  @ApiProperty({ enum: diskBuses }) diskBus!: string;
  @ApiProperty({ enum: nicModels }) nicModel!: string;
  @ApiProperty({ enum: videoModels }) video!: string;
  @ApiProperty({ enum: ['utc', 'localtime'] }) clock!: string;
  @ApiProperty() hyperv!: boolean;
  @ApiProperty() guestAgent!: boolean;
  @ApiProperty() sound!: boolean;
}

export class OsPresetMinimumDto {
  @ApiProperty() memoryMib!: number;
  @ApiProperty() diskGib!: number;
}

export class OsPresetDto {
  @ApiProperty({ enum: osPresetIds }) id!: string;
  @ApiProperty({ nullable: true, type: String }) osId!: string | null;
  @ApiProperty({ nullable: true, type: String }) icon!: string | null;
  @ApiProperty({ enum: ['linux', 'windows', 'bsd', 'other'] }) family!: string;
  @ApiProperty({ type: OsPresetHardwareDto }) defaults!: OsPresetHardwareDto;
  @ApiProperty({ type: OsPresetMinimumDto }) minimum!: OsPresetMinimumDto;
}

export class FirmwareSupportDto {
  @ApiProperty() uefi!: boolean;
  @ApiProperty() secureBoot!: boolean;
}

export class ProvisioningCapabilitiesDto {
  @ApiProperty() arch!: string;
  @ApiProperty({ nullable: true, type: String }) machineType!: string | null;
  @ApiProperty({ enum: ['kvm', 'qemu'] }) virtType!: string;
  @ApiProperty() cpuCount!: number;
  @ApiProperty() memoryMib!: number;
  @ApiProperty({ nullable: true, type: Number }) maxVcpus!: number | null;
  @ApiProperty({ type: FirmwareSupportDto }) firmware!: FirmwareSupportDto;
  @ApiProperty() tpm!: boolean;
  @ApiProperty({ enum: diskBuses, isArray: true }) diskBuses!: string[];
  @ApiProperty({ enum: videoModels, isArray: true }) videoModels!: string[];
  @ApiProperty({ enum: cpuModes, isArray: true }) cpuModes!: string[];
  @ApiProperty() sound!: boolean;
}

export class CreationOptionsDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({ type: ProvisioningCapabilitiesDto })
  capabilities!: ProvisioningCapabilitiesDto;
  @ApiProperty({ type: OsPresetDto, isArray: true }) presets!: OsPresetDto[];
  @ApiProperty({
    type: StoragePoolDto,
    isArray: true,
    description: 'The running pools.',
  })
  pools!: StoragePoolDto[];
  @ApiProperty({
    type: VolumeDto,
    isArray: true,
    description: 'The volumes of the running pools.',
  })
  volumes!: VolumeDto[];
  @ApiProperty({
    type: 'array',
    items: { $ref: '#/components/schemas/NetworkDto' },
  })
  networks!: Network[];
}

export class RemovalVolumeDto {
  @ApiProperty({ format: 'uuid' }) poolUuid!: string;
  @ApiProperty() poolName!: string;
  @ApiProperty() name!: string;
  @ApiProperty() capacityBytes!: number;
  @ApiProperty() path!: string;
}

export class RemovalPlanDiskDto {
  @ApiProperty() target!: string;
  @ApiProperty({ enum: ['disk', 'cdrom', 'floppy', 'lun'] }) device!: string;
  @ApiProperty({ type: RemovalVolumeDto, nullable: true })
  volume!: RemovalVolumeDto | null;
  @ApiProperty({ nullable: true, type: String }) source!: string | null;
  @ApiProperty({ type: String, isArray: true }) sharedWith!: string[];
  @ApiProperty() deletable!: boolean;
  @ApiProperty() suggested!: boolean;
}

export class RemovalPlanDto {
  @ApiProperty({ type: RemovalPlanDiskDto, isArray: true })
  disks!: RemovalPlanDiskDto[];
}

export class DeleteMachineDto {
  @ApiProperty({
    type: VolumeRefDto,
    isArray: true,
    description: 'Volumes to delete once the machine is gone.',
  })
  @IsArray()
  @ArrayMaxSize(64)
  @ValidateNested({ each: true })
  @Type(() => DeleteVolumeRefDto)
  volumes!: DeleteVolumeRefDto[];

  @ApiProperty({
    description: 'Turn a running machine off first instead of refusing.',
  })
  @IsBoolean()
  forceOff!: boolean;
}

export class DeleteVolumeRefDto {
  @ApiProperty({ format: 'uuid' })
  @IsString()
  @Matches(/^[0-9a-fA-F-]{36}$/)
  poolUuid!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(255)
  volume!: string;
}

export class FailedVolumeDto extends VolumeRefDto {
  @ApiProperty() reason!: string;
}

export class DeleteMachineResponseDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({ type: VolumeRefDto, isArray: true }) deleted!: VolumeRefDto[];
  @ApiProperty({ type: FailedVolumeDto, isArray: true })
  failed!: FailedVolumeDto[];
}

export class TemplateSummaryDto {
  @ApiProperty({ enum: osPresetIds }) osPreset!: string;
  @ApiProperty() vcpus!: number;
  @ApiProperty() memoryMib!: number;
  @ApiProperty({ nullable: true, type: Number }) diskBytes!: number | null;
  @ApiProperty({ nullable: true, enum: ['new', 'clone', 'existing'] })
  diskSource!: string | null;
  @ApiProperty({ enum: firmwares }) firmware!: string;
  @ApiProperty() hasInstallImage!: boolean;
}

export class MachineTemplateDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() description!: string;
  @ApiProperty() hostId!: string;
  @ApiProperty() enabled!: boolean;
  @ApiProperty({ nullable: true, type: Number }) maxPerUser!: number | null;
  @ApiProperty({
    description: 'How many machines from the template the caller owns.',
  })
  ownedByCaller!: number;
  @ApiProperty({ type: TemplateSummaryDto }) summary!: TemplateSummaryDto;
  @ApiProperty({
    nullable: true,
    allOf: [{ $ref: getSchemaPath(MachineRecipeDto) }],
    description: 'For administrators only.',
  })
  recipe!: MachineRecipeDto | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
}

export class MachineTemplateListDto {
  @ApiProperty({ type: MachineTemplateDto, isArray: true })
  templates!: MachineTemplateDto[];
}

export class SaveMachineTemplateDto {
  @ApiProperty() @IsString() @MaxLength(200) name!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;
  @ApiProperty() @IsString() @MaxLength(200) hostId!: string;
  @ApiProperty({ type: MachineRecipeDto }) @IsObject() recipe!: Record<
    string,
    unknown
  >;
  @ApiPropertyOptional({ nullable: true, type: Number })
  @IsOptional()
  maxPerUser?: number | null;
  @ApiProperty() @IsBoolean() enabled!: boolean;
}
