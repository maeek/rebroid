import type { ServiceHealth } from '@rebroid/core/contracts/diagnostics';
import {
  Inject,
  Injectable,
  Logger,
  Optional,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { FirewallAgentResponse } from '@rebroid/core/firewall/agent-client';
import {
  DOCKER_HEALTH,
  type DockerHealthPort,
} from '../docker/contracts/docker-health.port';
import { FirewallAgentClientService } from '../network-policy/services/firewall-agent-client.service';
import { SettingsService } from '../settings/settings.service';
import { OperationDeadline } from '../common/operation-deadline';
import type {
  HealthContribution,
  HealthContributionEntries,
} from './contracts/health-contribution';
import { HealthContributionRegistry } from './health-contribution.registry';
import {
  ANDROID_FEATURE,
  DOCKER_FEATURE,
} from '../feature-flags/feature-flag.registry';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../docker/contracts/local-engine.port';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { OcrSidecarHealthService } from './ocr-sidecar-health.service';

const SUMMARY_PROBE_FRESHNESS_MS = 5_000;
const RUNTIME_PROBE_FRESHNESS_MS = 60_000;
/** Summary probes back the shell and page gates, so a stalled Docker must not hold them. */
const SUMMARY_DOCKER_DEADLINE_MS = 3_000;
const FULL_DOCKER_DEADLINE_MS = 5_000;
const FULL_CONTRIBUTION_DEADLINE_MS = 10_000;

const notChecked = (message: string): ServiceHealth => ({
  ok: false,
  status: 'disabled',
  message,
});

class SummaryProbe<T> {
  private pending?: Promise<T>;
  private sample?: { value: T; expiresAt: number };
  private revision = 0;

  constructor(
    freshnessMs = SUMMARY_PROBE_FRESHNESS_MS,
    /** How long a sample stays fresh; failures can be retried sooner than healthy samples. */
    private readonly freshnessFor: (value: T) => number = () => freshnessMs,
  ) {}

  invalidate() {
    this.revision += 1;
    this.pending = undefined;
    this.sample = undefined;
  }

  read(useCache: boolean, collect: () => Promise<T>): Promise<T> {
    if (!useCache) return collect();
    if (this.sample && this.sample.expiresAt > Date.now()) {
      return Promise.resolve(this.sample.value);
    }
    if (this.pending) return this.pending;

    const revision = this.revision;
    const pending = collect()
      .then((value) => {
        if (revision === this.revision) {
          this.sample = {
            value,
            expiresAt: Date.now() + this.freshnessFor(value),
          };
        }
        return value;
      })
      .finally(() => {
        if (this.pending === pending) this.pending = undefined;
      });
    this.pending = pending;
    return pending;
  }
}

@Injectable()
export class OrchestratorDiagnosticsService implements OnModuleDestroy {
  private readonly dockerAvailability = new SummaryProbe<ServiceHealth>();
  private readonly runtime = new SummaryProbe<ServiceHealth>(
    RUNTIME_PROBE_FRESHNESS_MS,
    ({ ok }) => (ok ? RUNTIME_PROBE_FRESHNESS_MS : SUMMARY_PROBE_FRESHNESS_MS),
  );
  private readonly display = new SummaryProbe<ServiceHealth>();
  private readonly firewall = new SummaryProbe<FirewallAgentResponse>();
  private readonly ocr = new SummaryProbe<ServiceHealth>();
  private readonly contributionProbes = new Map<
    string,
    SummaryProbe<HealthContributionEntries>
  >();
  private readonly logger = new Logger(OrchestratorDiagnosticsService.name);
  private readonly unsubscribe: () => void;
  private readonly unsubscribeFeatures: () => void;
  private summarySettingsRevision = 0;

  constructor(
    @Inject(DOCKER_HEALTH) private readonly docker: DockerHealthPort,
    private readonly firewallAgent: FirewallAgentClientService,
    private readonly ocrSidecar: OcrSidecarHealthService,
    settings: SettingsService,
    private readonly features: FeatureFlagsService,
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
    // Optional so the existing diagnostics spec can construct the service without it.
    @Optional() private readonly contributions?: HealthContributionRegistry,
  ) {
    this.unsubscribe = settings.subscribeDiagnosticInputs(() => {
      this.summarySettingsRevision += 1;
      this.firewall.invalidate();
      this.ocr.invalidate();
    });
    const unsubscribeFeatures = features.subscribe(() => {
      for (const probe of [
        this.dockerAvailability,
        this.runtime,
        this.display,
        this.firewall,
        this.ocr,
        ...this.contributionProbes.values(),
      ])
        probe.invalidate();
    });
    const unsubscribeRemoved = contributions?.onUnregister((key) => {
      this.contributionProbes.delete(key);
    });
    this.unsubscribeFeatures = () => {
      unsubscribeFeatures();
      unsubscribeRemoved?.();
    };
  }

  onModuleDestroy() {
    this.unsubscribe();
    this.unsubscribeFeatures();
  }

  /**
   * The stored flags decide whether the engine is needed, so a deployment that lost its engine by mistake is not ready.
   * Docker does not need one here while an agent serves it.
   */
  async ready() {
    const dockerIsElsewhere =
      !this.localEngine.isInstalled() &&
      this.features.isInstalled(DOCKER_FEATURE);
    const needsEngine = this.features
      .getManifest()
      .features.some(
        ({ key, enabled }) =>
          enabled &&
          (key === ANDROID_FEATURE ||
            (key === DOCKER_FEATURE && !dockerIsElsewhere)),
      );
    const docker = needsEngine
      ? await this.docker.dockerHealth(this.dockerDeadline(false))
      : notChecked('Docker and Android are turned off.');
    return { ok: docker.ok || !needsEngine, services: { docker } };
  }

  async read(summary: boolean) {
    if (!summary) return this.collect(false);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const revision = this.summarySettingsRevision;
      try {
        const reading = await this.collect(true);
        if (revision === this.summarySettingsRevision) return reading;
      } catch (error) {
        if (revision === this.summarySettingsRevision) throw error;
      }
    }
    throw new ServiceUnavailableException(
      'Diagnostic settings changed. Try again.',
    );
  }

  private async collect(summary: boolean) {
    // Started with the built-in probes so a slow contribution adds no latency
    // of its own; it never rejects and carries its own deadline.
    const contributions = this.collectContributions(summary);
    const android = this.features.isEnabled(ANDROID_FEATURE);
    const engine = this.localEngine.isInstalled();
    const [docker, display, firewall, ocr] = await Promise.all([
      engine
        ? this.dockerAvailability.read(summary, () =>
            this.docker.dockerHealth(this.dockerDeadline(summary)),
          )
        : notChecked('This server has no container engine.'),
      android
        ? this.display.read(summary, () =>
            summary
              ? this.docker.displaySidecarSummaryHealth()
              : this.docker.displaySidecarHealth(),
          )
        : notChecked('Not checked while Android is off.'),
      this.firewall.read(summary, () => this.firewallHealth()),
      this.ocr.read(summary, () => this.ocrSidecar.health()),
    ]);
    const runtime = android
      ? await this.runtimeHealth(summary, docker.ok)
      : notChecked('Not checked while Android is off.');

    const contributed = await contributions;

    // What was not checked does not count, but stays listed under services.
    return {
      ok:
        (!engine || docker.ok) &&
        (!android || (runtime.ok && display.ok)) &&
        firewall.ok &&
        ocr.ok,
      docker: docker.ok,
      runtime: runtime.ok,
      display: display.ok,
      firewall: Boolean(firewall.ok),
      ocr: ocr.ok,
      services: {
        ...contributed,
        orchestrator: {
          ok: true,
          status: 'healthy',
          message: 'Orchestrator API is responding.',
        },
        docker,
        runtime,
        display,
        firewall,
        ocr,
      },
    };
  }

  private async runtimeHealth(
    summary: boolean,
    dockerOk: boolean,
  ): Promise<ServiceHealth> {
    if (!dockerOk)
      return {
        ok: false,
        status: 'offline',
        message:
          'Docker is unavailable, so runtime suitability cannot be inspected.',
      };
    return this.runtime.read(summary, () =>
      this.docker.runtimeSuitabilityHealth(this.dockerDeadline(summary)),
    );
  }

  private async collectContributions(summary: boolean) {
    const active = this.contributions?.enabled() ?? [];
    const results = await Promise.all(
      active.map(
        async (contribution) =>
          [
            contribution.key,
            await this.contribute(contribution, summary),
          ] as const,
      ),
    );
    return Object.fromEntries(results);
  }

  private contribute(
    contribution: HealthContribution,
    summary: boolean,
  ): Promise<HealthContributionEntries> {
    let probe = this.contributionProbes.get(contribution.key);
    if (!probe) {
      probe = new SummaryProbe(contribution.freshnessMs);
      this.contributionProbes.set(contribution.key, probe);
    }
    // A summary never waits longer than the Docker summary deadline.
    const timeoutMs = summary
      ? Math.min(
          contribution.deadlineMs?.summary ?? SUMMARY_DOCKER_DEADLINE_MS,
          SUMMARY_DOCKER_DEADLINE_MS,
        )
      : (contribution.deadlineMs?.full ?? FULL_CONTRIBUTION_DEADLINE_MS);
    return probe.read(summary, () =>
      this.runContribution(contribution, summary, timeoutMs),
    );
  }

  /** Never rejects: a throwing or slow probe becomes an offline entry with a safe message. */
  private async runContribution(
    contribution: HealthContribution,
    summary: boolean,
    timeoutMs: number,
  ): Promise<HealthContributionEntries> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Health probe deadline exceeded.')),
          timeoutMs,
        );
      });
      const probe = Promise.resolve().then(() =>
        contribution.probe({
          summary,
          deadline: new OperationDeadline(timeoutMs),
        }),
      );
      // A probe that settles after its deadline must not become an unhandled rejection.
      probe.catch(() => undefined);
      return await Promise.race([probe, timeout]);
    } catch (error) {
      this.logger.warn(
        `Health contribution ${contribution.key} failed: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return {
        [contribution.key]: {
          ok: false,
          status: 'offline',
          message: contribution.unavailableMessage,
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private dockerDeadline(summary: boolean) {
    return {
      deadline: new OperationDeadline(
        summary ? SUMMARY_DOCKER_DEADLINE_MS : FULL_DOCKER_DEADLINE_MS,
      ),
    };
  }

  private firewallHealth() {
    return this.firewallAgent.health().catch((error: unknown) => ({
      ok: false,
      status: 'offline',
      message:
        error instanceof Error
          ? error.message
          : 'Firewall agent is unavailable.',
    }));
  }
}
