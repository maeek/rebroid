import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  androidDeviceCommandResultSchema,
  androidDeviceDetailRefreshSchema,
  androidDeviceGalleryRowSchema,
  androidDeviceNavigationRowSchema,
  androidDeviceRemovalSchema,
  androidDeviceSchema,
  androidDeviceSummarySchema,
  cloneAndroidDeviceSchema,
  createManagedAndroidDeviceSchema,
  defaultImagePlayServicesSchema,
  hostGraphicsSchema,
  listAndroidDeviceNavigationSchema,
  listAndroidDevicesQuerySchema,
  listAndroidDeviceSummariesQuerySchema,
  removeAndroidDeviceQuerySchema,
  updateAndroidDeviceSchema,
  type AndroidDeviceRemoval,
  type CloneAndroidDevice,
  type CreateManagedAndroidDevice,
  type DefaultImagePlayServices,
  type HostGraphics,
  type ListAndroidDeviceNavigation,
  type ListAndroidDevicesQuery,
  type ListAndroidDeviceSummariesQuery,
  type RemoveAndroidDeviceQuery,
  type UpdateAndroidDevice,
} from '@rebroid/core/contracts/android-devices';
import {
  androidDeviceViewerTargetSchema,
  type AndroidDeviceViewerTarget,
} from '@rebroid/core/contracts/android-runtime';
import { z } from 'zod';
import { ApplicationCommandResultDto } from '../common/dto/application-command-result.dto';
import {
  AndroidApplicationGalleryRowDto,
  AndroidApplicationNavigationRowDto,
} from '../common/dto/android-application-catalog-row.dto';
import { AndroidApplicationResponseDto } from '../common/dto/android-application-response.dto';
import { AndroidDeviceViewerTargetDto } from '../common/dto/android-application-viewer-runtime.dto';
import { AndroidApplicationSummaryResponseDto } from '../common/dto/android-application-summary-response.dto';
import { HostGraphicsService } from '../feature/host-graphics.service';
import { AndroidAppsLifecycleService } from '../lifecycle/services/android-apps-lifecycle.service';
import { AndroidAppsQueryService } from '../common/services/android-apps-query.service';
import {
  ApiOpenMachineQuota,
  OpenMachineQuota,
} from '../../open-machine-ledger/contracts/open-machine-quota.decorator';
import { ApiImageAccess, ImageAccess } from './application-image-access-header';
import type { ApplicationImageAccess } from '../lifecycle/utils/application-image-access';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';

@ApiTags('devices')
@RequiresFeature('feature.android')
@Controller('devices')
export class AndroidAppsController {
  constructor(
    private readonly lifecycle: AndroidAppsLifecycleService,
    private readonly queries: AndroidAppsQueryService,
    private readonly graphics: HostGraphicsService,
  ) {}

  @Get('host-graphics')
  @ApiOperation({
    summary: 'List the GPUs of this server that Android devices can use.',
  })
  @ApiOkResponse({ standardSchema: hostGraphicsSchema })
  hostGraphics(): Promise<HostGraphics> {
    return this.graphics.read();
  }

  @Get('default-image/play-services')
  @ApiOperation({
    summary: 'Check Google Play services on the configured default app image.',
  })
  @ApiOkResponse({ standardSchema: defaultImagePlayServicesSchema })
  defaultImagePlayServices(): Promise<DefaultImagePlayServices> {
    return this.lifecycle.defaultImagePlayServices();
  }

  @Post()
  @ApiOpenMachineQuota()
  @ApiImageAccess()
  @ApiOperation({
    summary: 'Provision a managed Android device.',
  })
  @ApiCreatedResponse({ standardSchema: androidDeviceCommandResultSchema })
  @ApiBadRequestResponse({
    description: 'The request contains invalid fields.',
    schema: {
      type: 'object',
      required: ['statusCode', 'message', 'fields'],
      properties: {
        statusCode: { type: 'integer', example: 400 },
        message: { type: 'array', items: { type: 'string' } },
        fields: { type: 'array', items: { type: 'string' }, example: ['name'] },
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description:
      'The container engine could not be reached during image inspection.',
    schema: {
      type: 'object',
      required: ['statusCode', 'code', 'message'],
      properties: {
        statusCode: { type: 'integer', example: 503 },
        code: { type: 'string', example: 'container_engine_unavailable' },
        message: { type: 'string' },
      },
    },
  })
  @ApiConflictResponse({
    description:
      'The open-app limit is reached or the uploaded APK or required Firewall feature is unavailable.',
    schema: {
      type: 'object',
      required: ['statusCode', 'code', 'message'],
      properties: {
        statusCode: { type: 'integer', example: 409 },
        code: {
          type: 'string',
          enum: [
            'apk_unavailable',
            'feature_disabled',
            'feature_unsupported',
            'open_app_quota_exceeded',
          ],
        },
        message: { type: 'string' },
      },
    },
  })
  async create(
    @Body({ schema: createManagedAndroidDeviceSchema })
    dto: CreateManagedAndroidDevice,
    @OpenMachineQuota() maxOpenApps?: number,
    @ImageAccess() imageAccess?: ApplicationImageAccess,
  ) {
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.create(dto, maxOpenApps, imageAccess),
    );
  }

  @Post(':id/clone')
  @ApiOpenMachineQuota()
  @ApiImageAccess()
  @ApiOperation({
    summary:
      'Create a separate owner-scoped application from an existing app definition.',
  })
  @ApiCreatedResponse({ standardSchema: androidDeviceCommandResultSchema })
  async clone(
    @Param('id') id: string,
    @Body({ schema: cloneAndroidDeviceSchema }) dto: CloneAndroidDevice,
    @OpenMachineQuota() maxOpenApps?: number,
    @ImageAccess() imageAccess?: ApplicationImageAccess,
  ) {
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.clone(id, dto, maxOpenApps, imageAccess),
    );
  }

  @Get()
  @ApiOkResponse({ standardSchema: z.array(androidDeviceSchema) })
  async list(
    @Query({ schema: listAndroidDevicesQuerySchema })
    query: ListAndroidDevicesQuery,
  ) {
    return (await this.queries.listStored(query)).map((app) =>
      AndroidApplicationResponseDto.fromEntity(app),
    );
  }

  @Get('gallery')
  @ApiOkResponse({ standardSchema: z.array(androidDeviceGalleryRowSchema) })
  async listGallery(
    @Query({ schema: listAndroidDevicesQuerySchema })
    query: ListAndroidDevicesQuery,
  ) {
    return (await this.queries.listGallery(query)).map((app) =>
      AndroidApplicationGalleryRowDto.fromEntity(app),
    );
  }

  @Post('navigation')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: z.array(androidDeviceNavigationRowSchema) })
  async listNavigation(
    @Body({ schema: listAndroidDeviceNavigationSchema })
    query: ListAndroidDeviceNavigation,
  ) {
    return (await this.queries.listNavigation(query)).map((app) =>
      AndroidApplicationNavigationRowDto.fromEntity(app),
    );
  }

  @Get('summaries')
  @ApiOperation({
    summary:
      'List lightweight app state for navigation and polling without Docker reconciliation.',
  })
  @ApiOkResponse({ standardSchema: z.array(androidDeviceSummarySchema) })
  async listSummaries(
    @Query({ schema: listAndroidDeviceSummariesQuerySchema })
    query: ListAndroidDeviceSummariesQuery,
  ) {
    return (await this.queries.listSummaries(query)).map((app) =>
      AndroidApplicationSummaryResponseDto.fromEntity(app),
    );
  }

  @Get(':id/viewer-runtime')
  @ApiOkResponse({ standardSchema: androidDeviceViewerTargetSchema })
  async getViewerRuntime(
    @Param('id') id: string,
  ): Promise<AndroidDeviceViewerTarget> {
    return AndroidDeviceViewerTargetDto.fromRuntime(
      await this.queries.getViewerRuntime(id),
    );
  }

  @Get(':id/detail')
  @ApiQuery({ name: 'revision', type: String, required: false })
  @ApiOkResponse({ standardSchema: androidDeviceDetailRefreshSchema })
  refreshDetail(@Param('id') id: string, @Query('revision') known?: string) {
    return this.queries.refreshDetail(id, known);
  }

  @Get(':id')
  @ApiOkResponse({ standardSchema: androidDeviceSchema })
  get(@Param('id') id: string) {
    return this.queries.getDetail(id);
  }

  @Patch(':id')
  @ApiImageAccess()
  @ApiOkResponse({ standardSchema: androidDeviceCommandResultSchema })
  async update(
    @Param('id') id: string,
    @Body({ schema: updateAndroidDeviceSchema }) dto: UpdateAndroidDevice,
    @ImageAccess() imageAccess?: ApplicationImageAccess,
  ) {
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.update(id, dto, imageAccess),
    );
  }

  @Delete(':id')
  @ApiOkResponse({ standardSchema: androidDeviceRemovalSchema })
  remove(
    @Param('id') id: string,
    @Query({ schema: removeAndroidDeviceQuerySchema })
    query: RemoveAndroidDeviceQuery,
  ): Promise<AndroidDeviceRemoval> {
    return this.lifecycle.remove(id, query);
  }
}
