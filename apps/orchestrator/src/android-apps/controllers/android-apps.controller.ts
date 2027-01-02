import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  cloneAndroidDeviceSchema,
  createManagedAndroidDeviceSchema,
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
import { type AndroidDeviceViewerTarget } from '@rebroid/core/contracts/android-runtime';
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
import { OpenMachineQuota } from '../../open-machine-ledger/contracts/open-machine-quota.decorator';
import { ImageAccess } from './application-image-access-header';
import type { ApplicationImageAccess } from '../lifecycle/utils/application-image-access';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { DeviceCaller } from '../../zones/contracts/device-caller.decorator';
import {
  ZONES,
  type ZoneMember,
  type ZonesPort,
} from '../../zones/contracts/zones.port';

@RequiresFeature('feature.android')
@Controller('devices')
export class AndroidAppsController {
  constructor(
    private readonly lifecycle: AndroidAppsLifecycleService,
    private readonly queries: AndroidAppsQueryService,
    private readonly graphics: HostGraphicsService,
    @Inject(ZONES)
    private readonly zones: Pick<ZonesPort, 'assertMayUse'>,
  ) {}

  @Get('host-graphics')
  hostGraphics(): Promise<HostGraphics> {
    return this.graphics.read();
  }

  @Get('default-image/play-services')
  defaultImagePlayServices(): Promise<DefaultImagePlayServices> {
    return this.lifecycle.defaultImagePlayServices();
  }

  @Post()
  async create(
    @Body({ schema: createManagedAndroidDeviceSchema })
    dto: CreateManagedAndroidDevice,
    @DeviceCaller() caller: ZoneMember,
    @OpenMachineQuota() maxOpenApps?: number,
    @ImageAccess() imageAccess?: ApplicationImageAccess,
  ) {
    this.zones.assertMayUse(caller, 'local');
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.create(dto, maxOpenApps, imageAccess),
    );
  }

  @Post(':id/clone')
  async clone(
    @Param('id') id: string,
    @Body({ schema: cloneAndroidDeviceSchema }) dto: CloneAndroidDevice,
    @DeviceCaller() caller: ZoneMember,
    @OpenMachineQuota() maxOpenApps?: number,
    @ImageAccess() imageAccess?: ApplicationImageAccess,
  ) {
    this.zones.assertMayUse(caller, 'local');
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.clone(id, dto, maxOpenApps, imageAccess),
    );
  }

  @Get()
  async list(
    @Query({ schema: listAndroidDevicesQuerySchema })
    query: ListAndroidDevicesQuery,
  ) {
    return (await this.queries.listStored(query)).map((app) =>
      AndroidApplicationResponseDto.fromEntity(app),
    );
  }

  @Get('gallery')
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
  async listNavigation(
    @Body({ schema: listAndroidDeviceNavigationSchema })
    query: ListAndroidDeviceNavigation,
  ) {
    return (await this.queries.listNavigation(query)).map((app) =>
      AndroidApplicationNavigationRowDto.fromEntity(app),
    );
  }

  /**
   * List lightweight app state for navigation and polling without Docker
   * reconciliation.
   */
  @Get('summaries')
  async listSummaries(
    @Query({ schema: listAndroidDeviceSummariesQuerySchema })
    query: ListAndroidDeviceSummariesQuery,
  ) {
    return (await this.queries.listSummaries(query)).map((app) =>
      AndroidApplicationSummaryResponseDto.fromEntity(app),
    );
  }

  @Get(':id/viewer-runtime')
  async getViewerRuntime(
    @Param('id') id: string,
  ): Promise<AndroidDeviceViewerTarget> {
    return AndroidDeviceViewerTargetDto.fromRuntime(
      await this.queries.getViewerRuntime(id),
    );
  }

  @Get(':id/detail')
  refreshDetail(@Param('id') id: string, @Query('revision') known?: string) {
    return this.queries.refreshDetail(id, known);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.queries.getDetail(id);
  }

  @Patch(':id')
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
  remove(
    @Param('id') id: string,
    @Query({ schema: removeAndroidDeviceQuerySchema })
    query: RemoveAndroidDeviceQuery,
  ): Promise<AndroidDeviceRemoval> {
    return this.lifecycle.remove(id, query);
  }
}
