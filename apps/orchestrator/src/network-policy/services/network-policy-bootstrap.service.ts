import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { setTimeout as delay } from 'node:timers/promises';
import {
  NETWORK_POLICY_TARGETS,
  type NetworkPolicyTargetsPort,
  type RestrictedRuntimePolicyTarget,
} from '../contracts/network-policy-targets.port';
import { readPolicyTargets } from '../utils/network-policy.utils';
import { getErrorMessage } from '../../common/error-message';
import { NetworkPolicyService } from './network-policy.service';
import { NetworkPolicyRuntimeService } from './network-policy-runtime.service';
import {
  DOCKER_CONTAINER_LIFECYCLE,
  type DockerContainerLifecyclePort,
} from '../../docker/contracts/docker-container-lifecycle.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';

/** A target, and the source to read it from again. */
interface SourcedTarget {
  source: NetworkPolicyTargetsPort;
  target: RestrictedRuntimePolicyTarget;
}

@Injectable()
export class NetworkPolicyBootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger(NetworkPolicyBootstrapService.name);

  constructor(
    private readonly config: ConfigService,
    @Inject(NETWORK_POLICY_TARGETS)
    private readonly sources: NetworkPolicyTargetsPort[],
    private readonly policies: NetworkPolicyService,
    private readonly runtimes: NetworkPolicyRuntimeService,
    @Inject(DOCKER_CONTAINER_LIFECYCLE)
    private readonly containers: DockerContainerLifecyclePort,
    private readonly features: FeatureFlagsService,
  ) {}

  async onApplicationBootstrap() {
    if (!this.features.isEnabled('feature.firewall')) {
      this.logger.warn(
        'Firewall feature is disabled; existing host rules are left unchanged.',
      );
      return;
    }
    if (!this.config.get<boolean>('app.networkPolicy.bootstrap')) {
      this.logger.warn('Firewall policy restore is disabled for this run.');
      return;
    }

    let unverified: SourcedTarget[] = [];
    for (let attempt = 1; attempt <= 30; attempt += 1) {
      try {
        const startedAt = Date.now();
        const targets = await readPolicyTargets(this.sources);
        const result = await this.policies.restoreAtStartup(
          targets.map(({ target }) => target),
          startedAt,
        );
        if (result.complete) return;
        unverified = targets.filter(({ target }) =>
          result.unverified.includes(target),
        );
        this.logger.warn(
          `Firewall policy restore attempt ${attempt} is incomplete.`,
        );
      } catch (error) {
        this.logger.warn(
          `Firewall policy restore attempt ${attempt} failed: ${getErrorMessage(error)}`,
        );
      }
      if (attempt < 30) await delay(1000);
    }
    this.logger.error(
      'Firewall policies could not be restored during startup.',
    );
    await this.stopApplicationsWithUnverifiedPolicies(unverified).catch(
      (stopError) => {
        this.logger.error(
          `Could not stop applications with unverified firewall policies: ${getErrorMessage(stopError)}`,
        );
      },
    );
  }

  private async stopApplicationsWithUnverifiedPolicies(
    unverified: SourcedTarget[],
  ) {
    if (!unverified.length || !this.features.isEnabled('feature.firewall'))
      return;
    for (const { source, target: previous } of unverified) {
      if (previous.runsWithoutFirewall) continue;
      try {
        const runtime = await this.runtimes.observeStartupRuntime(previous);
        if (runtime.state !== 'live') continue;
        const [app] = await source.findRestrictedRuntimePolicyTargets([
          previous.id,
        ]);
        if (
          !app ||
          app.id !== previous.id ||
          app.containerId !== previous.containerId ||
          app.networkName !== previous.networkName ||
          app.networkPolicyRevision !== previous.networkPolicyRevision ||
          app.networkPolicyAllowCidrs !== previous.networkPolicyAllowCidrs ||
          app.networkPolicyAllowInternet !==
            previous.networkPolicyAllowInternet ||
          app.egressGatewayId !== previous.egressGatewayId ||
          !this.features.isEnabled('feature.firewall')
        ) {
          continue;
        }
        await this.containers.stopContainer(app.containerId);
      } catch (error) {
        this.logger.error(
          `Could not stop unverified runtime for ${previous.id}: ${getErrorMessage(error)}`,
        );
      }
    }
  }
}
