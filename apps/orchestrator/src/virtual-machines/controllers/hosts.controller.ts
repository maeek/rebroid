import {
  BadRequestException,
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
  ApiBody,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../libvirt/contracts/libvirt-hosts.port';
import {
  LIBVIRT_INVENTORY,
  type LibvirtInventoryPort,
} from '@rebroid/libvirt-adapter/contracts';
import {
  AcceptHostKeyDto,
  CreateAgentHostDto,
  CreatedHostDto,
  CreateHostPipe,
  CreateSshHostDto,
  EnrolHostDto,
  HostAgentCommandDto,
  HostDto,
  HostEnrolmentDto,
  HostPublicKeyDto,
  PublicKeyQueryDto,
  hostDto,
  hostEnrolmentDto,
  UpdateHostDto,
} from '../dto/host.dto';
import { HostResourcesDto, hostResourcesDto } from '../dto/host-resources.dto';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/**
 * Libvirt hosts and the admin operations on them. The orchestrator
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

  @Get('agent-command')
  @ApiOperation({
    summary:
      'Show the command and the Compose file that start an agent, without a token.',
  })
  @ApiOkResponse({ type: HostAgentCommandDto })
  agentCommand(): HostAgentCommandDto {
    return this.hosts.agentCommand();
  }

  @Post()
  @ApiOperation({
    summary:
      'Add a host. Answers with the command that starts its agent, or with the key to authorize on an SSH host.',
  })
  @ApiExtraModels(CreateAgentHostDto, CreateSshHostDto)
  @ApiBody({
    schema: {
      oneOf: [
        { $ref: getSchemaPath(CreateAgentHostDto) },
        { $ref: getSchemaPath(CreateSshHostDto) },
      ],
      discriminator: {
        propertyName: 'kind',
        mapping: {
          agent: getSchemaPath(CreateAgentHostDto),
          ssh: getSchemaPath(CreateSshHostDto),
        },
      },
    },
  })
  @ApiCreatedResponse({ type: CreatedHostDto })
  async create(
    @Body(CreateHostPipe) dto: CreateAgentHostDto | CreateSshHostDto,
  ): Promise<CreatedHostDto> {
    if (dto.kind === 'ssh') {
      const { kind: _, ...input } = dto;
      const { host, publicKey } = await this.hosts.createSshHost(input);
      return { host: hostDto(host), enrolment: null, publicKey };
    }
    const { name, address } = dto;
    const { host, enrolment } = await this.hosts.createAgentHost({
      name,
      address,
    });
    return {
      host: hostDto(host),
      enrolment: hostEnrolmentDto(enrolment),
      publicKey: null,
    };
  }

  @Post(':hostId/enrolment')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Make a new command that starts the agent of a host. An older command stops working; the agent it has, or its SSH connection, works until the new command is used. An SSH host turns into an agent host then.',
  })
  @ApiOkResponse({ type: HostEnrolmentDto })
  async enrol(
    @Param('hostId') hostId: string,
    @Body() dto: EnrolHostDto,
  ): Promise<HostEnrolmentDto> {
    return hostEnrolmentDto(await this.hosts.enrol(hostId, dto.address));
  }

  @Patch(':hostId')
  @ApiOperation({
    summary: 'Rename, enable or disable a host, or move an SSH host.',
  })
  @ApiOkResponse({ type: HostDto })
  async update(
    @Param('hostId') hostId: string,
    @Body() dto: UpdateHostDto,
  ): Promise<HostDto> {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new BadRequestException('Give at least one field.');
    }
    return hostDto(await this.hosts.update(hostId, dto));
  }

  @Delete(':hostId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a host and close its connections.' })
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
      "An SSH host's newest public key and suggested authorized_keys line. Answers 409 once the host has connected with its key.",
  })
  @ApiOkResponse({ type: HostPublicKeyDto })
  publicKey(
    @Param('hostId') hostId: string,
    @Query() query: PublicKeyQueryDto,
  ): Promise<HostPublicKeyDto> {
    return this.hosts.getPublicKey(hostId, query.from);
  }

  @Post(':hostId/rekey')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Generate a new key pair for an SSH host. The old key stays in use until a connect with the new one succeeds.',
  })
  @ApiOkResponse({ type: HostPublicKeyDto })
  rekey(
    @Param('hostId') hostId: string,
    @Query() query: PublicKeyQueryDto,
  ): Promise<HostPublicKeyDto> {
    return this.hosts.rekey(hostId, query.from);
  }

  @Post(':hostId/reconnect')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Connect to an SSH host now instead of after the retry wait. Returns the host once the attempt ended.',
  })
  @ApiOkResponse({ type: HostDto })
  async reconnect(@Param('hostId') hostId: string): Promise<HostDto> {
    return hostDto(await this.hosts.reconnect(hostId));
  }

  @Post(':hostId/accept-host-key')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Pin the key of an SSH host that the admin confirmed.',
  })
  @ApiNoContentResponse()
  async acceptHostKey(
    @Param('hostId') hostId: string,
    @Body() dto: AcceptHostKeyDto,
  ): Promise<void> {
    await this.hosts.acceptHostKey(hostId, dto.fingerprint);
  }
}
