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
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  type AcceptHostKey,
  acceptHostKeySchema,
  type AgentCommandQuery,
  agentCommandQuerySchema,
  type CreatedHost,
  createdHostSchema,
  type CreateHost,
  createHostSchema,
  type EnrolHost,
  enrolHostSchema,
  type Host,
  type HostAgentCommand,
  hostAgentCommandSchema,
  type HostEnrolment,
  hostEnrolmentSchema,
  hostListSchema,
  type HostPublicKey,
  hostPublicKeySchema,
  type HostResources,
  hostResourcesSchema,
  hostSchema,
  type PublicKeyQuery,
  publicKeyQuerySchema,
  type UpdateHost,
  updateHostSchema,
} from '@rebroid/core/virtual-machines/hosts';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../libvirt/contracts/libvirt-hosts.port';
import {
  LIBVIRT_INVENTORY,
  type LibvirtInventoryPort,
} from '@rebroid/libvirt-adapter/contracts';
import { hostDto, hostEnrolmentDto } from '../dto/host.dto';
import { hostResourcesDto } from '../dto/host-resources.dto';
import {
  RequiresAnyFeature,
  RequiresFeature,
} from '../../feature-flags/feature-flags.guard';
import {
  DOCKER_FEATURE,
  VIRTUAL_MACHINES_FEATURE,
} from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/**
 * Hosts and the admin operations on them. An agent serves the libvirt of its
 * host, its Docker engine or both, so either feature opens these routes; what
 * only libvirt has needs virtual machines. The orchestrator does not check who
 * calls: the BFF limits these routes to admins.
 */
@ApiTags('virtual-machines-hosts')
@Controller('virtual-machines/hosts')
@RequiresAnyFeature(VIRTUAL_MACHINES_FEATURE, DOCKER_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
export class HostsController {
  constructor(
    @Inject(LIBVIRT_HOSTS) private readonly hosts: LibvirtHostsPort,
    @Inject(LIBVIRT_INVENTORY) private readonly inventory: LibvirtInventoryPort,
    private readonly features: FeatureFlagsService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'List the hosts. The state is that of libvirt, which is disabled while virtual machines are off.',
  })
  @ApiOkResponse({ standardSchema: hostListSchema })
  list(): Host[] {
    return this.hosts.list().map(hostDto);
  }

  @Get('agent-command')
  @ApiOperation({
    summary:
      'Show the command and the Compose file that start an agent, without a token.',
  })
  @ApiOkResponse({ standardSchema: hostAgentCommandSchema })
  agentCommand(
    @Query({ schema: agentCommandQuerySchema }) options: AgentCommandQuery,
  ): HostAgentCommand {
    return this.hosts.agentCommand(options);
  }

  @Post()
  @ApiOperation({
    summary:
      'Add a host. Answers with the command that starts its agent, or with the key to authorize on an SSH host.',
  })
  @ApiCreatedResponse({ standardSchema: createdHostSchema })
  async create(
    @Body({ schema: createHostSchema }) dto: CreateHost,
  ): Promise<CreatedHost> {
    if (dto.kind === 'ssh') {
      // SSH reaches libvirt only.
      this.features.assertEnabled(VIRTUAL_MACHINES_FEATURE);
      const { kind: _, ...input } = dto;
      const { host, publicKey } = await this.hosts.createSshHost(input);
      return { host: hostDto(host), enrolment: null, publicKey };
    }
    const { name, address, virtualMachines, docker } = dto;
    const { host, enrolment } = await this.hosts.createAgentHost({
      name,
      address,
      virtualMachines,
      docker,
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
  @ApiOkResponse({ standardSchema: hostEnrolmentSchema })
  async enrol(
    @Param('hostId') hostId: string,
    @Body({ schema: enrolHostSchema }) { address, docker }: EnrolHost,
  ): Promise<HostEnrolment> {
    return hostEnrolmentDto(
      await this.hosts.enrol(hostId, address, { docker }),
    );
  }

  @Patch(':hostId')
  @ApiOperation({
    summary: 'Rename, enable or disable a host, or move an SSH host.',
  })
  @ApiOkResponse({ standardSchema: hostSchema })
  async update(
    @Param('hostId') hostId: string,
    @Body({ schema: updateHostSchema }) dto: UpdateHost,
  ): Promise<Host> {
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
  @RequiresFeature(VIRTUAL_MACHINES_FEATURE)
  @ApiOperation({
    summary:
      'Live CPU and memory of a connected host, from libvirt node statistics. CPU times are cumulative counters.',
  })
  @ApiOkResponse({ standardSchema: hostResourcesSchema })
  async resources(@Param('hostId') hostId: string): Promise<HostResources> {
    return hostResourcesDto(await this.inventory.readHostResources(hostId));
  }

  @Get(':hostId/public-key')
  @RequiresFeature(VIRTUAL_MACHINES_FEATURE)
  @ApiOperation({
    summary:
      "An SSH host's newest public key and suggested authorized_keys line. Answers 409 once the host has connected with its key.",
  })
  @ApiOkResponse({ standardSchema: hostPublicKeySchema })
  publicKey(
    @Param('hostId') hostId: string,
    @Query({ schema: publicKeyQuerySchema }) query: PublicKeyQuery,
  ): Promise<HostPublicKey> {
    return this.hosts.getPublicKey(hostId, query.from);
  }

  @Post(':hostId/rekey')
  @RequiresFeature(VIRTUAL_MACHINES_FEATURE)
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Generate a new key pair for an SSH host. The old key stays in use until a connect with the new one succeeds.',
  })
  @ApiOkResponse({ standardSchema: hostPublicKeySchema })
  rekey(
    @Param('hostId') hostId: string,
    @Query({ schema: publicKeyQuerySchema }) query: PublicKeyQuery,
  ): Promise<HostPublicKey> {
    return this.hosts.rekey(hostId, query.from);
  }

  @Post(':hostId/reconnect')
  @RequiresFeature(VIRTUAL_MACHINES_FEATURE)
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Connect to an SSH host now instead of after the retry wait. Returns the host once the attempt ended.',
  })
  @ApiOkResponse({ standardSchema: hostSchema })
  async reconnect(@Param('hostId') hostId: string): Promise<Host> {
    return hostDto(await this.hosts.reconnect(hostId));
  }

  @Post(':hostId/accept-host-key')
  @RequiresFeature(VIRTUAL_MACHINES_FEATURE)
  @HttpCode(204)
  @ApiOperation({
    summary: 'Pin the key of an SSH host that the admin confirmed.',
  })
  @ApiNoContentResponse()
  async acceptHostKey(
    @Param('hostId') hostId: string,
    @Body({ schema: acceptHostKeySchema }) dto: AcceptHostKey,
  ): Promise<void> {
    await this.hosts.acceptHostKey(hostId, dto.fingerprint);
  }
}
