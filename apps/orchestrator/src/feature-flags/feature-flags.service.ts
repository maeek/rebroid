import {
  ConflictException,
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { errorBody } from '../common/errors/error-body';
import { SerialQueue } from '../common/serial-queue';
import { SettingsSubscribers } from '../settings/settings-subscribers';
import {
  FEATURE_FLAG_SETTINGS,
  type FeatureFlagSettingsStorage,
  type PersistedSettingsSection,
} from '../settings/contracts/settings-ports';
import {
  featureFlagSettingsCodec,
  type PersistedFeatureFlags,
} from './feature-flag-settings';
import type { FeatureDisableBlocker } from './contracts/feature-disable-blocker';
import type {
  FeatureFlagManifestDto,
  FeatureFlagStateDto,
  UpdateFeatureFlagsDto,
} from './dto/feature-flags.dto';
import {
  defaultRuntimeFeatureFlagValues,
  featureFlagDefinitions,
  featureFlagRegistry,
  isFeatureFlagKey,
  type FeatureFlagKey,
} from './feature-flag.registry';

type FeatureSnapshot = Readonly<{
  revision: number;
  states: Readonly<Record<FeatureFlagKey, FeatureFlagStateDto>>;
}>;

export class FeatureDisabledException extends ConflictException {
  constructor(key: FeatureFlagKey) {
    super(
      errorBody('feature_disabled', `${key} is disabled.`, {
        statusCode: 409,
        feature: key,
      }),
    );
  }
}

@Injectable()
export class FeatureFlagsService implements OnModuleInit, OnModuleDestroy {
  private snapshot: FeatureSnapshot;
  private unsubscribe?: () => void;
  private readonly subscribers = new SettingsSubscribers(
    FeatureFlagsService.name,
  );
  private readonly settings: PersistedSettingsSection<PersistedFeatureFlags>;
  private readonly disableBlockers = new Set<FeatureDisableBlocker>();
  private readonly supportSources = new Map<
    FeatureFlagKey,
    Set<() => boolean>
  >();
  /** Flag writes, with their disable blockers, and the work that must not slip between them. */
  private readonly stableFlags = new SerialQueue();

  constructor(
    @Inject(FEATURE_FLAG_SETTINGS) storage: FeatureFlagSettingsStorage,
    private readonly config: ConfigService,
  ) {
    this.settings = storage.attachFeatureFlags(
      featureFlagSettingsCodec((key) => this.config.get(key)),
    );
    this.snapshot = this.buildSnapshot(this.settings.defaults());
  }

  async onModuleInit() {
    this.unsubscribe = await this.settings.subscribeWithCurrent(
      (featureFlags, initial) => {
        if (!initial && featureFlags.revision === this.snapshot.revision)
          return;
        this.snapshot = this.buildSnapshot(featureFlags);
        if (!initial) this.subscribers.notify();
      },
    );
  }

  onModuleDestroy() {
    this.unsubscribe?.();
    this.subscribers.clear();
  }

  getManifest(): FeatureFlagManifestDto {
    const snapshot = this.snapshot;
    return {
      revision: snapshot.revision,
      features: featureFlagDefinitions.map(({ key }) => snapshot.states[key]),
    };
  }

  isEnabled(key: FeatureFlagKey) {
    return this.snapshot.states[key].effective;
  }

  /** False when the deployment does not include the feature's service. */
  isInstalled(key: FeatureFlagKey) {
    return this.snapshot.states[key].supported;
  }

  assertEnabled(key: FeatureFlagKey) {
    const state = this.snapshot.states[key];
    if (state.enabled && state.supported) return;
    if (state.supported) throw new FeatureDisabledException(key);
    throw new ConflictException(
      errorBody(
        'feature_unsupported',
        `${key} is not supported by this deployment.`,
        { statusCode: 409, feature: key },
      ),
    );
  }

  subscribe(subscriber: () => void) {
    return this.subscribers.subscribe(subscriber);
  }

  /**
   * Runs the operation while no flag write is in progress. A change that a
   * disable blocker guards (for example routing a device through an egress
   * gateway) checks its feature and saves inside, so a blocker cannot pass
   * between that check and the save.
   */
  runWithStableFlags<T>(operation: () => Promise<T>): Promise<T> {
    return this.stableFlags.run(operation);
  }

  /**
   * Adds a second way for a feature to count as supported, beside its
   * `supportConfigKey`: for example a remote libvirt host that exists. Call
   * `refreshSupport` whenever the answer changes. Returns a function that
   * removes the source.
   */
  registerSupportSource(key: FeatureFlagKey, source: () => boolean) {
    const sources = this.supportSources.get(key) ?? new Set();
    sources.add(source);
    this.supportSources.set(key, sources);
    return () => {
      sources.delete(source);
    };
  }

  /**
   * Re-reads every feature's support, after a registered support source
   * changed its answer, and notifies subscribers when a feature's support or
   * effective state changed. Stored values and the revision stay as they are.
   */
  refreshSupport() {
    const current = this.snapshot;
    let changed = false;
    const states = { ...current.states };
    for (const definition of featureFlagDefinitions) {
      const state = current.states[definition.key];
      const supported = this.isSupported(definition.key);
      if (supported === state.supported) continue;
      changed = true;
      states[definition.key] = Object.freeze({
        ...state,
        supported,
        effective: state.enabled && supported && state.syncStatus === 'applied',
      });
    }
    if (!changed) return;
    this.snapshot = Object.freeze({
      revision: current.revision,
      states: Object.freeze(states),
    });
    this.subscribers.notify();
  }

  /** Adds a check that runs before any of its features is turned off. Returns a function that removes it. */
  registerDisableBlocker(blocker: FeatureDisableBlocker) {
    this.disableBlockers.add(blocker);
    return () => {
      this.disableBlockers.delete(blocker);
    };
  }

  markSynchronization(
    key: FeatureFlagKey,
    revision: number,
    syncStatus: 'applied' | 'failed',
  ) {
    const current = this.snapshot;
    if (current.revision !== revision) return;
    const state = current.states[key];
    if (state.syncStatus === syncStatus) return;
    this.snapshot = Object.freeze({
      revision: current.revision,
      states: Object.freeze({
        ...current.states,
        [key]: Object.freeze({
          ...state,
          effective:
            syncStatus === 'applied' && state.enabled && state.supported,
          syncStatus,
        }),
      }),
    });
  }

  update(dto: UpdateFeatureFlagsDto) {
    return this.stableFlags.run(() => this.applyUpdate(dto));
  }

  private async applyUpdate(dto: UpdateFeatureFlagsDto) {
    const seen = new Set<FeatureFlagKey>();
    for (const change of dto.changes) {
      if (!isFeatureFlagKey(change.key)) {
        throw new ConflictException(
          errorBody('unknown_feature', `Unknown feature ${change.key}.`, {
            statusCode: 409,
            feature: change.key,
          }),
        );
      }
      if (seen.has(change.key)) {
        throw new ConflictException(
          errorBody(
            'feature_dependency_conflict',
            `Feature ${change.key} was changed more than once.`,
            { statusCode: 409, feature: change.key },
          ),
        );
      }
      seen.add(change.key);
    }
    const changes = this.withDisabledDependents(dto.changes);
    await this.assertCanDisable(
      changes
        .filter(
          (change) =>
            !change.enabled && this.snapshot.states[change.key].enabled,
        )
        .map((change) => change.key),
    );

    await this.settings.update((persisted) => {
      if (persisted.revision !== dto.revision) {
        throw new ConflictException(
          errorBody(
            'feature_revision_conflict',
            'Feature flags changed since they were loaded.',
            {
              statusCode: 409,
              expectedRevision: dto.revision,
              actualRevision: persisted.revision,
            },
          ),
        );
      }

      const values = { ...persisted.values };
      let changed = false;
      for (const change of changes) {
        const definition = featureFlagRegistry[change.key];
        if (definition.control === 'deployment') {
          throw new ConflictException(
            errorBody(
              'feature_read_only',
              `${change.key} is controlled by the deployment.`,
              { statusCode: 409, feature: change.key },
            ),
          );
        }
        if (change.enabled && !this.isSupported(change.key)) {
          throw new ConflictException(
            errorBody(
              'feature_unsupported',
              `${change.key} is not supported by this deployment.`,
              { statusCode: 409, feature: change.key },
            ),
          );
        }
        if (values[change.key] !== change.enabled) {
          values[change.key] = change.enabled;
          changed = true;
        }
      }

      this.validateRelationships(values);
      if (!changed) return persisted;

      return { revision: persisted.revision + 1, values };
    });

    return this.getManifest();
  }

  reset(revision: number) {
    const defaults = defaultRuntimeFeatureFlagValues((key) =>
      this.config.get(key),
    );
    return this.update({
      revision,
      changes: featureFlagDefinitions
        .filter((definition) => definition.control === 'runtime')
        .map((definition) => ({
          key: definition.key,
          enabled: defaults[definition.key] ?? false,
        })),
    });
  }

  /**
   * Adds turning off every enabled runtime feature that needs a feature these changes turn off,
   * so API clients can turn off a dependency alone. A change that keeps a dependent on still
   * conflicts. The disable blockers of the dependents run too.
   */
  private withDisabledDependents(
    changes: UpdateFeatureFlagsDto['changes'],
  ): { key: FeatureFlagKey; enabled: boolean }[] {
    const expanded = changes.map((change) => ({
      key: change.key,
      enabled: change.enabled,
    }));
    const explicit = new Set(expanded.map((change) => change.key));
    const off = new Set(
      expanded.filter((change) => !change.enabled).map((change) => change.key),
    );
    for (let added = true; added;) {
      added = false;
      for (const definition of featureFlagDefinitions) {
        if (
          off.has(definition.key) ||
          explicit.has(definition.key) ||
          definition.control !== 'runtime' ||
          !this.snapshot.states[definition.key].enabled ||
          !definition.dependencies.some((key) => off.has(key))
        )
          continue;
        off.add(definition.key);
        expanded.push({ key: definition.key, enabled: false });
        added = true;
      }
    }
    return expanded;
  }

  private async assertCanDisable(keys: readonly FeatureFlagKey[]) {
    if (!keys.length) return;
    for (const blocker of this.disableBlockers) {
      if (blocker.features.some((key) => keys.includes(key)))
        await blocker.assertCanDisable();
    }
  }

  private buildSnapshot(featureFlags: PersistedFeatureFlags): FeatureSnapshot {
    const states = {} as Record<FeatureFlagKey, FeatureFlagStateDto>;
    for (const definition of featureFlagDefinitions) {
      const supported = this.isSupported(definition.key);
      const enabled =
        definition.control === 'deployment'
          ? definition.defaultEnabled
          : (featureFlags.values[definition.key] ?? definition.defaultEnabled);
      const needsSynchronization = definition.owner === 'display';
      states[definition.key] = Object.freeze({
        key: definition.key,
        owner: definition.owner,
        revision: featureFlags.revision,
        description: definition.description,
        control: definition.control,
        mutable: definition.control === 'runtime',
        enabled,
        supported,
        effective: enabled && supported && !needsSynchronization,
        syncStatus: needsSynchronization ? 'pending' : 'applied',
        disablePolicy: definition.disablePolicy,
        lifecycle: definition.lifecycle,
        removalCondition: definition.removalCondition,
        dependencies: Object.freeze([...definition.dependencies]),
        conflicts: Object.freeze([...definition.conflicts]),
      });
    }
    return Object.freeze({
      revision: featureFlags.revision,
      states: Object.freeze(states),
    });
  }

  private isSupported(key: FeatureFlagKey) {
    const { supportConfigKey } = featureFlagRegistry[key];
    if (!supportConfigKey) return true;
    if (this.config.get<string>(supportConfigKey)) return true;
    return [...(this.supportSources.get(key) ?? [])].some((source) => source());
  }

  private validateRelationships(
    runtimeValues: Partial<Record<FeatureFlagKey, boolean>>,
  ) {
    const values = Object.fromEntries(
      featureFlagDefinitions.map((definition) => [
        definition.key,
        definition.control === 'deployment'
          ? definition.defaultEnabled
          : (runtimeValues[definition.key] ?? definition.defaultEnabled),
      ]),
    ) as Record<FeatureFlagKey, boolean>;
    for (const definition of featureFlagDefinitions) {
      if (!values[definition.key]) continue;
      const missing = definition.dependencies.find((key) => !values[key]);
      const conflict = definition.conflicts.find((key) => values[key]);
      if (!missing && !conflict) continue;
      throw new ConflictException(
        errorBody(
          'feature_dependency_conflict',
          missing
            ? `${definition.key} requires ${missing}.`
            : `${definition.key} conflicts with ${conflict}.`,
          {
            statusCode: 409,
            feature: definition.key,
            relatedFeature: missing ?? conflict,
          },
        ),
      );
    }
  }
}
