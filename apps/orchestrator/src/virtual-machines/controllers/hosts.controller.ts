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
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../libvirt/contracts/libvirt-hosts.port';
import {
  LIBVIRT_INVENTORY,
  type LibvirtInventoryPort,
} from '../../libvirt/contracts/libvirt-inventory.port';
import {
  AcceptHostKeyDto,
  CreatedHostDto,
  CreateRemoteHostDto,
  HostDto,
  hostDto,
  HostPublicKeyDto,
  PublicKeyQueryDto,
  UpdateRemoteHostDto,
} from '../dto/host.dto';
import { HostResourcesDto, hostResourcesDto } from '../dto/host-resources.dto';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/**
 * Libvirt hosts and the admin operations on remote hosts. The orchestrator
 * does not check who calls: the BFF limits these routes to admins.
 */
@ApiTags('virtual-machines-hosts')
@Controller('virtual-machines/hosts')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
export class HostsController {
  constructor(
    @Inject(LIBVIRT_HOSTS) private readonly hosts: LibvirtHostsPort,
    @Inject(LIBVIRT_INVENTORY) private readonly inventory: LibvirtInventoryPort,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List libvirt hosts with their state.' })
  @ApiOkResponse({ type: [HostDto] })
  list(): HostDto[] {
    return this.hosts.list().map(hostDto);
  }

  @Post()
  @ApiOperation({
    summary:
      'Add a remote host. Generates its key and returns the public key and a suggested authorized_keys line.',
  })
  @ApiCreatedResponse({ type: CreatedHostDto })
  async create(@Body() dto: CreateRemoteHostDto): Promise<CreatedHostDto> {
    const { publicKey, authorizedKey, suggestedSshdConfig, pending, ...host } =
      await this.hosts.create(dto);
    return {
      ...hostDto(host),
      publicKey,
      authorizedKey,
      suggestedSshdConfig,
      pending,
    };
  }

  @Patch(':hostId')
  @ApiOperation({ summary: 'Rename, move, enable or disable a remote host.' })
  @ApiOkResponse({ type: HostDto })
  async update(
    @Param('hostId') hostId: string,
    @Body() dto: UpdateRemoteHostDto,
  ): Promise<HostDto> {
    return hostDto(await this.hosts.update(hostId, dto));
  }

  @Delete(':hostId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a remote host and close its connections.' })
  @ApiNoContentResponse()
  async remove(@Param('hostId') hostId: string): Promise<void> {
    await this.hosts.remove(hostId);
  }

  @Get(':hostId/resources')
  @ApiOperation({
    summary:
      'Live CPU and memory of a connected host, from libvirt node statistics. CPU times are cumulative counters.',
  })
  @ApiOkResponse({ type: HostResourcesDto })
  async resources(@Param('hostId') hostId: string): Promise<HostResourcesDto> {
    return hostResourcesDto(await this.inventory.readHostResources(hostId));
  }

  @Get(':hostId/public-key')
  @ApiOperation({
    summary:
      "A remote host's newest public key and suggested authorized_keys line. Answers 409 once the host has connected with its key.",
  })
  @ApiOkResponse({ type: HostPublicKeyDto })
  publicKey(
    @Param('hostId') hostId: string,
    @Query() query: PublicKeyQueryDto,
  ): Promise<HostPublicKeyDto> {
    return this.hosts.getPublicKey(hostId, { from: query.from });
  }

  @Post(':hostId/reconnect')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Connect to a remote host now instead of after the retry wait. Returns the host once the attempt ended.',
  })
  @ApiOkResponse({ type: HostDto })
  async reconnect(@Param('hostId') hostId: string): Promise<HostDto> {
    return hostDto(await this.hosts.reconnect(hostId));
  }

  @Post(':hostId/rekey')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Generate a new key pair. The old key stays in use until a connect with the new one succeeds.',
  })
  @ApiOkResponse({ type: HostPublicKeyDto })
  rekey(
    @Param('hostId') hostId: string,
    @Query() query: PublicKeyQueryDto,
  ): Promise<HostPublicKeyDto> {
    return this.hosts.rekey(hostId, { from: query.from });
  }

  @Post(':hostId/accept-host-key')
  @HttpCode(204)
  @ApiOperation({ summary: 'Pin the host key the admin confirmed.' })
  @ApiNoContentResponse()
  async acceptHostKey(
    @Param('hostId') hostId: string,
    @Body() dto: AcceptHostKeyDto,
  ): Promise<void> {
    await this.hosts.acceptHostKey(hostId, dto.fingerprint);
  }
}
