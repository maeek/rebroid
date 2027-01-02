import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  SaveWorkspaceTemplate,
  WorkspaceTemplateSettings,
} from '@rebroid/core/contracts/container-workspaces';
import { localHostId } from '@rebroid/core/contracts/host-values';
import { ipv4CidrsOverlap } from '@rebroid/core/firewall/policy';
import { errorBody } from '../../common/errors/error-body';
import {
  EGRESS_GATEWAYS,
  type EgressGatewaysPort,
} from '../../egress-gateways/contracts/egress-gateways.port';
import {
  isEgressRoutingEnabled,
  unknownEgressGatewayError,
} from '../../egress-gateways/contracts/egress-routing';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { OfferedImages } from '../catalog/offered-images.service';
import { WorkspaceQuotaService } from '../lifecycle/workspace-quota.service';

/** A setting that this deployment cannot give a container. */
interface SettingsProblem {
  /** The field of the request that saves the template. */
  field: string;
  message: string;
}

export const gatewayField = 'settings.network.egressGatewayId';

export const invalidTemplate = ({ field, message }: SettingsProblem) =>
  new BadRequestException(
    errorBody('validation', message, { fields: [field] }),
  );

/**
 * What a template may set depends on the deployment, which can change after
 * the template was saved, so a start asks again.
 */
@Injectable()
export class WorkspaceTemplateRules {
  private readonly workspaceSubnets: string[];

  constructor(
    config: ConfigService,
    private readonly images: OfferedImages,
    private readonly quota: WorkspaceQuotaService,
    private readonly features: FeatureFlagsService,
    @Inject(EGRESS_GATEWAYS)
    private readonly gateways: Pick<EgressGatewaysPort, 'describeGateways'>,
  ) {
    this.workspaceSubnets = config.getOrThrow<string[]>(
      'app.streamRelay.workspaceSubnets',
    );
  }

  /** The first thing about the image that the start would not follow, or null. */
  imageProblemOf(
    image: SaveWorkspaceTemplate['image'],
    { appArguments, environment }: WorkspaceTemplateSettings,
  ): SettingsProblem | null {
    const offered =
      image.source === 'catalogue' ? this.images.find(image.id) : undefined;
    if (image.source === 'catalogue' && !offered)
      return {
        field: 'image.id',
        message: 'Rebroid does not offer this image.',
      };
    if (appArguments === '') return null;
    const variable = offered?.start.argumentsVariable;
    if (!variable)
      return {
        field: 'settings.appArguments',
        message: 'The image takes no arguments for its app.',
      };
    if (environment.some(({ name }) => name === variable))
      return {
        field: 'settings.environment',
        message: `${variable} already has the arguments for the app.`,
      };
    return null;
  }

  /** The first thing that keeps a container from starting with these settings, or null. */
  problemOf({
    cpus,
    memoryMb,
    network,
  }: WorkspaceTemplateSettings): SettingsProblem | null {
    const { maxCpus, maxMemoryMb } = this.quota.limits;
    if (memoryMb > maxMemoryMb)
      return {
        field: 'settings.memoryMb',
        message: `This deployment gives the containers of one account at most ${maxMemoryMb} MB of memory.`,
      };
    if (cpus > maxCpus)
      return {
        field: 'settings.cpus',
        message: `This deployment gives the containers of one account at most ${maxCpus} CPUs.`,
      };
    for (const allowed of network.localNetworks) {
      const own = this.workspaceSubnets.find((subnet) =>
        ipv4CidrsOverlap(subnet, allowed),
      );
      if (own)
        return {
          field: 'settings.network.localNetworks',
          message: `${allowed} includes addresses of ${own}, which the networks of other containers use.`,
        };
    }
    if (network.egressGatewayId === null) return null;
    if (!network.internet)
      return {
        field: gatewayField,
        message: 'An egress gateway needs internet access.',
      };
    if (!isEgressRoutingEnabled(this.features))
      return {
        field: gatewayField,
        message:
          'Egress gateways need the features Egress gateways and Firewall enforcement.',
      };
    return null;
  }

  /** The servers come from the template, and a gateway is on Rebroid's own. */
  serversProblemOf(
    servers: readonly string[] | null | undefined,
    { network }: Pick<WorkspaceTemplateSettings, 'network'>,
  ): SettingsProblem | null {
    if (network.egressGatewayId === null) return null;
    return !servers || servers.includes(localHostId)
      ? null
      : {
          field: 'servers',
          message:
            'An egress gateway is on the server of Rebroid alone, so the template has to run there.',
        };
  }

  /** Refuses a gateway that does not exist. A template that has one keeps it from being deleted. */
  async assertGatewayExists(gatewayId: string | null) {
    if (gatewayId === null) return;
    const known = await this.gateways.describeGateways([gatewayId]);
    if (!known.has(gatewayId)) throw unknownEgressGatewayError(gatewayField);
  }
}
