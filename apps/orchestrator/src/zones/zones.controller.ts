import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { accountIdSchema } from '@rebroid/core/contracts/accounts';
import {
  type ZoneMemberKind,
  zoneMemberKinds,
} from '@rebroid/core/contracts/zone-values';
import {
  type CreateZone,
  createZoneSchema,
  type PlaceInZones,
  placeInZonesSchema,
  type UpdateZone,
  updateZoneSchema,
  type Zone,
} from '@rebroid/core/contracts/zones';
import { AGENTS_FEATURE } from '../feature-flags/feature-flag.registry';
import { RequiresFeature } from '../feature-flags/feature-flags.guard';
import { ZonesService } from './zones.service';

const isMemberKind = (kind: string): kind is ZoneMemberKind =>
  zoneMemberKinds.some((known) => known === kind);

/**
 * The zones and who is in them. The orchestrator does not check who calls: the
 * BFF limits these routes to administrators.
 */
@Controller('zones')
@RequiresFeature(AGENTS_FEATURE)
export class ZonesController {
  constructor(private readonly zones: ZonesService) {}

  /** Every zone, the default one first. */
  @Get()
  list(): Zone[] {
    return this.zones.list();
  }

  /** Adds a zone. 409 `zone_name_taken` or `zone_limit_reached`. */
  @Post()
  create(@Body({ schema: createZoneSchema }) dto: CreateZone): Promise<Zone> {
    return this.zones.create(dto);
  }

  /** Changes what is given. A list replaces the one the zone has. */
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body({ schema: updateZoneSchema }) dto: UpdateZone,
  ): Promise<Zone> {
    return this.zones.update(id, dto);
  }

  /** Deletes a zone. 409 `zone_is_default` for the default one. */
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string): Promise<void> {
    return this.zones.remove(id);
  }

  /**
   * Puts an agent (`hosts`), an account (`users`) or a group (`groups`) into
   * these zones and takes it out of every other. Answers with all zones.
   */
  @Put('members/:kind/:memberId')
  async place(
    @Param('kind') kind: string,
    @Param('memberId') memberId: string,
    @Body({ schema: placeInZonesSchema }) dto: PlaceInZones,
  ): Promise<Zone[]> {
    if (!isMemberKind(kind) || !accountIdSchema.safeParse(memberId).success)
      throw new BadRequestException('Unknown kind or id of a member.');
    await this.zones.place(kind, memberId, dto.zoneIds);
    return this.zones.list();
  }
}
