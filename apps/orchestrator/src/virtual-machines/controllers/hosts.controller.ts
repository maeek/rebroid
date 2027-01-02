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
  type AcceptHostKey,
  acceptHostKeySchema,
  type AgentCommandQuery,
  agentCommandQuerySchema,
  type CreatedHost,
  type CreateHost,
  createHostSchema,
  type EnrolHost,
  enrolHostSchema,
  type Host,
  type HostAgentCommand,
  type HostEnrolment,
  type HostPublicKey,
  type HostResources,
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
import { ZONES, type ZonesPort } from '../../zones/contracts/zones.port';
import { hostDto, hostEnrolmentDto } from '../dto/host.dto';
import { hostResourcesDto } from '../dto/host-resources.dto';
import {
  RequiresAnyFeature,
  RequiresFeature,
} from '../../feature-flags/feature-flags.guard';
import {
  AGENTS_FEATURE,
  DOCKER_FEATURE,
  VIRTUAL_MACHINES_FEATURE,
} from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/**
 * Hosts and the admin operations on them. An agent serves the libvirt of its
 * host, its Docker engine or both, so either feature opens these routes. Agents
 * alone open them too, because the first agent can be what brings Docker. What
 * only libvirt has needs virtual machines. Adding a host or connecting to one
 * needs agents; removing one never does. The orchestrator does not check who
 * calls: the BFF limits these routes to admins.
 */
@Controller('virtual-machines/hosts')
@RequiresAnyFeature(VIRTUAL_MACHINES_FEATURE, DOCKER_FEATURE, AGENTS_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
export class HostsController {
  constructor(
    @Inject(LIBVIRT_HOSTS) private readonly hosts: LibvirtHostsPort,
    @Inject(LIBVIRT_INVENTORY) private readonly inventory: LibvirtInventoryPort,
    private readonly features: FeatureFlagsService,
    @Inject(ZONES)
    private readonly zones: Pick<
      ZonesPort,
      'addHost' | 'removeHost' | 'assertExist'
    >,
  ) {}

  /**
   * List the hosts, only Rebroid's own while agents are off. The state is that of libvirt, which is disabled while
   * virtual machines are off.
   */
  @Get()
  list(): Host[] {
    return this.hosts.listShown().map(hostDto);
  }

  /**
   * Show the command and the Compose file that start an agent, without a token.
   */
  @Get('agent-command')
  @RequiresFeature(AGENTS_FEATURE)
  agentCommand(
    @Query({ schema: agentCommandQuerySchema }) options: AgentCommandQuery,
  ): HostAgentCommand {
    return this.hosts.agentCommand(options);
  }

  /**
   * Add a host. Answers with the command that starts its agent, or with the key
   * to authorize on an SSH host. Without `zoneIds` the host goes into the
   * default zone.
   */
  @Post()
  @RequiresFeature(AGENTS_FEATURE)
  async create(
    @Body({ schema: createHostSchema }) dto: CreateHost,
  ): Promise<CreatedHost> {
    const { zoneIds } = dto;
    // Asked first, so that no host is added and then left out of every zone.
    if (zoneIds) this.zones.assertExist(zoneIds);
    if (dto.kind === 'ssh') {
      // SSH reaches libvirt only.
      this.features.assertEnabled(VIRTUAL_MACHINES_FEATURE);
      const { kind: _, zoneIds: __, ...input } = dto;
      const { host, publicKey } = await this.hosts.createSshHost(input);
      await this.zones.addHost(host.id, zoneIds);
      return { host: hostDto(host), enrolment: null, publicKey };
    }
    const { name, address, virtualMachines, docker, containerWorkspaces } = dto;
    const { host, enrolment } = await this.hosts.createAgentHost({
      name,
      address,
      virtualMachines,
      docker,
      containerWorkspaces,
    });
    await this.zones.addHost(host.id, zoneIds);
    return {
      host: hostDto(host),
      enrolment: hostEnrolmentDto(enrolment),
      publicKey: null,
    };
  }

  /**
   * Make a new command that starts the agent of a host. An older command stops
   * working; the agent it has, or its SSH connection, works until the new
   * command is used. An SSH host turns into an agent host then.
   */
  @Post(':hostId/enrolment')
  @RequiresFeature(AGENTS_FEATURE)
  @HttpCode(200)
  async enrol(
    @Param('hostId') hostId: string,
    @Body({ schema: enrolHostSchema }) { address, ...options }: EnrolHost,
  ): Promise<HostEnrolment> {
    return hostEnrolmentDto(await this.hosts.enrol(hostId, address, options));
  }

  @Patch(':hostId')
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
  async remove(@Param('hostId') hostId: string): Promise<void> {
    await this.hosts.remove(hostId);
    await this.zones.removeHost(hostId);
  }

  /**
   * Live CPU and memory of a connected host, from libvirt node statistics. CPU
   * times are cumulative counters.
   */
  @Get(':hostId/resources')
  @RequiresFeature(VIRTUAL_MACHINES_FEATURE)
  async resources(@Param('hostId') hostId: string): Promise<HostResources> {
    return hostResourcesDto(await this.inventory.readHostResources(hostId));
  }

  /**
   * An SSH host's newest public key and suggested authorized_keys line. Answers
   * 409 once the host has connected with its key.
   */
  @Get(':hostId/public-key')
  @RequiresFeature(VIRTUAL_MACHINES_FEATURE, AGENTS_FEATURE)
  publicKey(
    @Param('hostId') hostId: string,
    @Query({ schema: publicKeyQuerySchema }) query: PublicKeyQuery,
  ): Promise<HostPublicKey> {
    return this.hosts.getPublicKey(hostId, query.from);
  }

  /**
   * Generate a new key pair for an SSH host. The old key stays in use until a
   * connect with the new one succeeds.
   */
  @Post(':hostId/rekey')
  @RequiresFeature(VIRTUAL_MACHINES_FEATURE, AGENTS_FEATURE)
  @HttpCode(200)
  rekey(
    @Param('hostId') hostId: string,
    @Query({ schema: publicKeyQuerySchema }) query: PublicKeyQuery,
  ): Promise<HostPublicKey> {
    return this.hosts.rekey(hostId, query.from);
  }

  /**
   * Connect to an SSH host now instead of after the retry wait. Returns the
   * host once the attempt ended.
   */
  @Post(':hostId/reconnect')
  @RequiresFeature(VIRTUAL_MACHINES_FEATURE, AGENTS_FEATURE)
  @HttpCode(200)
  async reconnect(@Param('hostId') hostId: string): Promise<Host> {
    return hostDto(await this.hosts.reconnect(hostId));
  }

  @Post(':hostId/accept-host-key')
  @RequiresFeature(VIRTUAL_MACHINES_FEATURE, AGENTS_FEATURE)
  @HttpCode(204)
  async acceptHostKey(
    @Param('hostId') hostId: string,
    @Body({ schema: acceptHostKeySchema }) dto: AcceptHostKey,
  ): Promise<void> {
    await this.hosts.acceptHostKey(hostId, dto.fingerprint);
  }
}
