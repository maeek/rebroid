import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { errorBody } from '../common/errors/error-body';
import { SerialQueue } from '../common/serial-queue';
import { SettingsSubscribers } from '../settings/settings-subscribers';
import {
  FEATURE_FLAG_SETTINGS,
  type FeatureFlagSettingsStorage,
  type FeatureSettingsSection,
  type PersistedSettingsSection,
} from '../settings/contracts/settings-ports';
import {
  featureFlagSettingsCodec,
  type PersistedFeatureFlags,
  type PersistedFeatureShutdown,
} from './feature-flag-settings';
import type { FeatureDisableBlocker } from './contracts/feature-disable-blocker';
import type { FeatureShutdownHandler } from './contracts/feature-shutdown-handler';
import {
  isSupportedStatus,
  type FeatureSupport,
  type FeatureSupportProbe,
} from './contracts/feature-support-probe';
import type {
  ApplyUsageSetupDto,
  FeatureDisableImpactDto,
  FeatureFlagManifestDto,
  FeatureFlagStateDto,
  UpdateFeatureFlagsDto,
  UsageSetupDto,
  UsageSetupOptionId,
} from './dto/feature-flags.dto';
import {
  defaultRuntimeFeatureFlagValues,
  DOCKER_FEATURE,
  featureFlagDefinitions,
  featureFlagRegistry,
  isFeatureFlagKey,
  type FeatureFlagKey,
} from './feature-flag.registry';

type FeatureSnapshot = Readonly<{
  revision: number;
  states: Readonly<Record<FeatureFlagKey, FeatureFlagStateDto>>;
}>;

type Section = FeatureSettingsSection<PersistedFeatureFlags>;
type FeatureChange = { key: FeatureFlagKey; enabled: boolean };

/** How long startup waits for all probes together before it reports the rest as unreachable. */
export const STARTUP_PROBE_DEADLINE_MS = 5_000;
/** How long a periodic or requested probe may take. */
const PROBE_DEADLINE_MS = 10_000;
/** How often support is checked again after startup. */
const PROBE_INTERVAL_MS = 60_000;

const notCheckedYet: FeatureSupport = {
  status: 'unreachable',
  message: 'Not checked yet.',
};
const noProbe: FeatureSupport = { status: 'available', message: '' };

/** Which flags each usage setup option sets, and the options it needs. */
const usageSetupOptions: readonly {
  id: UsageSetupOptionId;
  flag: FeatureFlagKey;
  requires: UsageSetupOptionId[];
}[] = [
  { id: 'android', flag: 'feature.android', requires: ['docker'] },
  { id: 'docker', flag: 'feature.docker', requires: [] },
  { id: 'virtual-machines', flag: 'feature.virtual-machines', requires: [] },
];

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

const unsupported = (key: FeatureFlagKey) =>
  new ConflictException(
    errorBody(
      'feature_unsupported',
      `${key} is not supported by this deployment.`,
      { statusCode: 409, feature: key },
    ),
  );

/** The error code a failed teardown step carries, without its message. */
const errorCodeOf = (error: unknown) => {
  const response =
    error && typeof error === 'object' && 'getResponse' in error
      ? (error as { getResponse(): unknown }).getResponse()
      : undefined;
  const code =
    response && typeof response === 'object' && 'code' in response
      ? (response as { code: unknown }).code
      : undefined;
  return typeof code === 'string' ? code : 'internal';
};

/** Settles with the probe's answer, or `unreachable` once the deadline passes. Never rejects. */
const runProbe = async (
  probe: FeatureSupportProbe,
  deadline: AbortSignal,
): Promise<FeatureSupport> => {
  const timedOut: FeatureSupport = {
    status: 'unreachable',
    message: 'Did not answer in time.',
  };
  if (deadline.aborted) return timedOut;
  let onAbort: (() => void) | undefined;
  const expired = new Promise<FeatureSupport>((resolve) => {
    onAbort = () => resolve(timedOut);
    deadline.addEventListener('abort', onAbort, { once: true });
  });
  const answered = Promise.resolve()
    .then(() => probe.probe(deadline))
    .catch((): FeatureSupport => ({
      status: 'unreachable',
      message: 'The check failed.',
    }));
  try {
    return await Promise.race([answered, expired]);
  } finally {
    if (onAbort) deadline.removeEventListener('abort', onAbort);
  }
};

@Injectable()
export class FeatureFlagsService
  implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(FeatureFlagsService.name);
  private snapshot: FeatureSnapshot;
  private section: Section;
  private unsubscribe?: () => void;
  private readonly subscribers = new SettingsSubscribers(
    FeatureFlagsService.name,
  );
  private readonly settings: PersistedSettingsSection<Section>;
  private readonly disableBlockers = new Set<FeatureDisableBlocker>();
  private readonly supportProbes = new Set<FeatureSupportProbe>();
  /** The latest answer of each probed feature's own probe. */
  private readonly probedSupport = new Map<FeatureFlagKey, FeatureSupport>();
  private readonly shutdownHandlers = new Map<
    FeatureFlagKey,
    FeatureShutdownHandler
  >();
  private readonly teardowns = new Map<
    FeatureFlagKey,
    { revision: number; controller: AbortController; done: Promise<void> }
  >();
  /** Synchronization the owning service reported, by feature, for one revision. */
  private readonly reportedSync = new Map<
    FeatureFlagKey,
    { revision: number; status: 'applied' | 'failed' }
  >();
  private refreshing?: Promise<void>;
  private probeTimer?: NodeJS.Timeout;
  /** Flag writes, with their disable blockers, and the work that must not slip between them. */
  private readonly stableFlags = new SerialQueue();

  constructor(
    @Inject(FEATURE_FLAG_SETTINGS) storage: FeatureFlagSettingsStorage,
  ) {
    this.settings = storage.attachFeatureFlags(featureFlagSettingsCodec());
    this.section = this.settings.defaults();
    this.snapshot = this.buildSnapshot();
  }

  async onModuleInit() {
    this.unsubscribe = await this.settings.subscribeWithCurrent(
      (section, initial) => {
        if (!initial && !this.sectionChanged(section)) return;
        this.section = section;
        this.rebuild(!initial);
      },
    );
  }

  /** Probes run once all modules have registered theirs, then teardown left over from before a restart resumes. */
  async onApplicationBootstrap() {
    await this.refreshProbes(STARTUP_PROBE_DEADLINE_MS, true);
    this.probeTimer = setInterval(() => {
      void this.refreshProbes(PROBE_DEADLINE_MS, false);
    }, PROBE_INTERVAL_MS);
    this.probeTimer.unref?.();
    this.resumeTeardowns();
  }

  onModuleDestroy() {
    this.unsubscribe?.();
    this.subscribers.clear();
    if (this.probeTimer) clearInterval(this.probeTimer);
    for (const teardown of this.teardowns.values()) teardown.controller.abort();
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

  /** False when the deployment does not provide what the feature needs. */
  isInstalled(key: FeatureFlagKey) {
    return this.snapshot.states[key].supported;
  }

  assertEnabled(key: FeatureFlagKey) {
    const state = this.snapshot.states[key];
    if (!state.supported) throw unsupported(key);
    if (
      !state.enabled ||
      state.dependencies.some(
        (dependency) => !this.snapshot.states[dependency].enabled,
      )
    )
      throw new FeatureDisabledException(key);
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

  /** Adds a check that runs before any of its features is turned off. Returns a function that removes it. */
  registerDisableBlocker(blocker: FeatureDisableBlocker) {
    this.disableBlockers.add(blocker);
    return () => {
      this.disableBlockers.delete(blocker);
    };
  }

  /** Adds a check of what the deployment provides for its features. Returns a function that removes it. */
  registerSupportProbe(probe: FeatureSupportProbe) {
    this.supportProbes.add(probe);
    for (const key of probe.features)
      if (!this.probedSupport.has(key))
        this.probedSupport.set(key, notCheckedYet);
    this.rebuild(false);
    return () => {
      this.supportProbes.delete(probe);
      for (const key of probe.features) this.probedSupport.delete(key);
      this.rebuild(false);
    };
  }

  /** Adds the teardown of a `stop_active` feature. Returns a function that removes it. */
  registerShutdownHandler(handler: FeatureShutdownHandler) {
    if (this.shutdownHandlers.has(handler.feature))
      throw new Error(`${handler.feature} already has a shutdown handler.`);
    this.shutdownHandlers.set(handler.feature, handler);
    return () => {
      if (this.shutdownHandlers.get(handler.feature) === handler)
        this.shutdownHandlers.delete(handler.feature);
    };
  }

  /** Records what the owning service reported. Subscribers hear of it only when a feature starts or stops working. */
  markSynchronization(
    keys: readonly FeatureFlagKey[],
    revision: number,
    syncStatus: 'applied' | 'failed',
  ) {
    const before = this.snapshot;
    if (before.revision !== revision) return;
    const changed = keys.filter(
      (key) => before.states[key].syncStatus !== syncStatus,
    );
    if (!changed.length) return;
    for (const key of changed)
      this.reportedSync.set(key, { revision, status: syncStatus });
    this.rebuild(false);
    if (
      featureFlagDefinitions.some(
        ({ key }) =>
          before.states[key].effective !== this.snapshot.states[key].effective,
      )
    )
      this.subscribers.notify();
  }

  /** Checks what the deployment provides again and returns the manifest. */
  async refreshSupport() {
    await this.refreshProbes(PROBE_DEADLINE_MS, false);
    return this.getManifest();
  }

  /** Runs a failed teardown again. */
  async retrySynchronization(key: string) {
    this.assertKnownChanges([{ key }]);
    if (!isFeatureFlagKey(key)) return this.getManifest();
    const shutdown = this.section.flags.shutdowns?.[key];
    if (
      shutdown &&
      shutdown.status !== 'applied' &&
      this.section.flags.values[key] === false &&
      this.shutdownHandlers.has(key)
    ) {
      await this.recordShutdown(key, shutdown.revision, 'pending');
      this.startTeardown(key, shutdown.revision);
    }
    return this.getManifest();
  }

  /** What turning these features off would also turn off, stop and detach. */
  async previewDisableImpact(
    changes: readonly FeatureChange[],
  ): Promise<FeatureDisableImpactDto> {
    this.assertKnownChanges(changes);
    const revision = this.snapshot.revision;
    const turningOff = this.withDisabledDependents(changes)
      .filter(
        (change) => !change.enabled && this.snapshot.states[change.key].enabled,
      )
      .map((change) => change.key);
    const impacts = await Promise.all(
      turningOff.flatMap((feature) => {
        const handler = this.shutdownHandlers.get(feature);
        return handler
          ? [handler.impact().then((items) => ({ feature, items }))]
          : [];
      }),
    );
    return { revision, features: turningOff, impacts };
  }

  update(dto: UpdateFeatureFlagsDto) {
    return this.stableFlags.run(async () => {
      this.assertKnownChanges(dto.changes);
      await this.commit(dto.revision, this.withDisabledDependents(dto.changes));
      return this.getManifest();
    });
  }

  reset(revision: number) {
    const defaults = defaultRuntimeFeatureFlagValues();
    return this.update({
      revision,
      changes: featureFlagDefinitions
        .filter((definition) => definition.control === 'runtime')
        .map((definition) => ({
          key: definition.key,
          enabled:
            (defaults[definition.key] ?? false) &&
            this.snapshot.states[definition.key].supported,
        })),
    });
  }

  getUsageSetup(): UsageSetupDto {
    const { setup } = this.section;
    return {
      status: setup.status,
      revision: this.snapshot.revision,
      completedAt: setup.completedAt,
      completedBy: setup.completedBy,
      options: usageSetupOptions.map((option) => {
        const state = this.snapshot.states[option.flag];
        return {
          id: option.id,
          flags: [option.flag],
          support: { ...state.support },
          selectable: state.supported,
          selected: state.enabled && state.supported,
          requires: [...option.requires],
        };
      }),
    };
  }

  /** Sets the flags of the usage setup options and marks the setup done, once. */
  applyUsageSetup(dto: ApplyUsageSetupDto) {
    return this.stableFlags.run(async () => {
      if (this.section.setup.status === 'done') throw setupCompleted();
      const selection = new Set(dto.selection);
      if (!selection.size)
        throw new BadRequestException(
          errorBody(
            'usage_selection_empty',
            'Select at least one way to use Rebroid.',
            { statusCode: 400 },
          ),
        );
      for (const option of usageSetupOptions) {
        if (!selection.has(option.id)) continue;
        const missing = option.requires.find((id) => !selection.has(id));
        if (missing) {
          const related = usageSetupOptions.find(({ id }) => id === missing)!;
          throw new ConflictException(
            errorBody(
              'feature_dependency_conflict',
              `${option.flag} requires ${related.flag}.`,
              {
                statusCode: 409,
                feature: option.flag,
                relatedFeature: related.flag,
              },
            ),
          );
        }
        if (!this.snapshot.states[option.flag].supported)
          throw unsupported(option.flag);
      }
      await this.commit(
        dto.revision,
        this.withDisabledDependents(
          usageSetupOptions.map((option) => ({
            key: option.flag,
            enabled: selection.has(option.id),
          })),
        ),
        { completedBy: dto.completedBy?.trim() || null, setupOnly: true },
      );
      return this.getManifest();
    });
  }

  private assertKnownChanges(changes: readonly { key: string }[]) {
    const seen = new Set<FeatureFlagKey>();
    for (const change of changes) {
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
  }

  /**
   * Saves the changes in one settings write and marks the usage setup done when a flag changes. A usage setup
   * marks it done even without a change, and refuses once it is done. Teardown of the features turned off starts
   * after the write.
   */
  private async commit(
    revision: number,
    changes: readonly FeatureChange[],
    options: { completedBy?: string | null; setupOnly?: boolean } = {},
  ) {
    await this.assertCanDisable(
      changes
        .filter(
          (change) =>
            !change.enabled && this.snapshot.states[change.key].enabled,
        )
        .map((change) => change.key),
    );

    await this.settings.update((persisted) => {
      if (options.setupOnly && persisted.setup.status === 'done')
        throw setupCompleted();
      if (persisted.flags.revision !== revision) {
        throw new ConflictException(
          errorBody(
            'feature_revision_conflict',
            'Feature flags changed since they were loaded.',
            {
              statusCode: 409,
              expectedRevision: revision,
              actualRevision: persisted.flags.revision,
            },
          ),
        );
      }

      const values = { ...persisted.flags.values };
      const shutdowns = { ...persisted.flags.shutdowns };
      const nextRevision = persisted.flags.revision + 1;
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
        if (change.enabled && !this.snapshot.states[change.key].supported)
          throw unsupported(change.key);
        const current = values[change.key] ?? definition.defaultEnabled;
        if (current === change.enabled) continue;
        values[change.key] = change.enabled;
        changed = true;
        if (change.enabled) delete shutdowns[change.key];
        else if (this.shutdownHandlers.has(change.key))
          shutdowns[change.key] = { revision: nextRevision, status: 'pending' };
      }

      this.validateRelationships(values);
      const finishesSetup =
        persisted.setup.status === 'pending' && (changed || options.setupOnly);
      if (!changed && !finishesSetup) return persisted;

      return {
        flags: changed
          ? { revision: nextRevision, values, shutdowns }
          : persisted.flags,
        setup: finishesSetup
          ? {
              status: 'done',
              completedAt: new Date().toISOString(),
              completedBy: options.completedBy ?? null,
            }
          : persisted.setup,
      };
    });
    this.resumeTeardowns(false);
  }

  /**
   * Adds turning off every enabled runtime feature that needs a feature these changes turn off,
   * so API clients can turn off a dependency alone. A change that keeps a dependent on still
   * conflicts. The disable blockers of the dependents run too.
   */
  private withDisabledDependents(
    changes: readonly { key: string; enabled: boolean }[],
  ): FeatureChange[] {
    const expanded = changes.map((change) => ({
      key: change.key as FeatureFlagKey,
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

  /**
   * Starts the teardown of every feature that is stored off with a teardown still to run, and stops the
   * teardowns of features that are back on. On startup a failed teardown runs again too.
   */
  private resumeTeardowns(includeFailed = true) {
    const { values, shutdowns = {} } = this.section.flags;
    for (const [key, teardown] of this.teardowns) {
      if (
        values[key] !== false ||
        shutdowns[key]?.revision !== teardown.revision
      )
        teardown.controller.abort();
    }
    for (const [key, shutdown] of Object.entries(shutdowns) as [
      FeatureFlagKey,
      PersistedFeatureShutdown,
    ][]) {
      if (values[key] !== false || shutdown.status === 'applied') continue;
      if (shutdown.status === 'failed' && !includeFailed) continue;
      if (!this.shutdownHandlers.has(key)) {
        // Nothing in this build tears the feature down.
        void this.recordShutdown(key, shutdown.revision, 'applied');
        continue;
      }
      this.startTeardown(key, shutdown.revision);
    }
  }

  private startTeardown(key: FeatureFlagKey, revision: number) {
    const running = this.teardowns.get(key);
    if (running?.revision === revision && !running.controller.signal.aborted)
      return;
    running?.controller.abort();
    const handler = this.shutdownHandlers.get(key)!;
    const controller = new AbortController();
    const done = (async () => {
      let status: 'applied' | 'failed' = 'applied';
      let errorCode: string | undefined;
      try {
        await handler.teardown(revision, controller.signal);
      } catch (error) {
        if (controller.signal.aborted) return;
        status = 'failed';
        errorCode = errorCodeOf(error);
        this.logger.warn(`Turning off ${key} failed with ${errorCode}.`);
      }
      if (controller.signal.aborted) return;
      await this.recordShutdown(key, revision, status, errorCode);
    })().finally(() => {
      if (this.teardowns.get(key)?.controller === controller)
        this.teardowns.delete(key);
    });
    this.teardowns.set(key, { revision, controller, done });
  }

  /** Waits for the running teardowns. For tests and shutdown. */
  async settleTeardowns() {
    while (this.teardowns.size)
      await Promise.all([...this.teardowns.values()].map(({ done }) => done));
  }

  /** Saves a teardown's status while the feature is still off at that revision. */
  private async recordShutdown(
    key: FeatureFlagKey,
    revision: number,
    status: PersistedFeatureShutdown['status'],
    errorCode?: string,
  ) {
    try {
      await this.settings.update((persisted) => {
        const shutdown = persisted.flags.shutdowns?.[key];
        if (
          persisted.flags.values[key] !== false ||
          shutdown?.revision !== revision ||
          (shutdown.status === status && shutdown.errorCode === errorCode)
        )
          return persisted;
        return {
          ...persisted,
          flags: {
            ...persisted.flags,
            shutdowns: {
              ...persisted.flags.shutdowns,
              [key]: { revision, status, ...(errorCode && { errorCode }) },
            },
          },
        };
      });
    } catch {
      this.logger.warn(`Could not save the teardown status of ${key}.`);
    }
  }

  private async refreshProbes(deadlineMs: number, startup: boolean) {
    if (this.refreshing) return this.refreshing;
    const refreshing = (async () => {
      const deadline = new AbortController();
      const timer = setTimeout(() => deadline.abort(), deadlineMs);
      const results = await Promise.all(
        [...this.supportProbes].map(
          async (probe) =>
            [probe, await runProbe(probe, deadline.signal)] as const,
        ),
      ).finally(() => clearTimeout(timer));
      for (const [probe, support] of results) {
        if (!this.supportProbes.has(probe)) continue;
        for (const key of probe.features) this.probedSupport.set(key, support);
      }
      this.rebuild(true);
      if (startup) {
        for (const key of this.probedFeatures()) {
          const { support } = this.snapshot.states[key];
          this.logger.log(
            `${key}: ${support.status}${support.message ? ` (${support.message})` : ''}`,
          );
        }
      }
    })().finally(() => {
      if (this.refreshing === refreshing) this.refreshing = undefined;
    });
    this.refreshing = refreshing;
    return refreshing;
  }

  /** Features with a probe of their own or a dependency that has one, in registry order. */
  private probedFeatures() {
    const probed = (key: FeatureFlagKey): boolean =>
      this.probedSupport.has(key) ||
      featureFlagRegistry[key].dependencies.some(probed);
    return featureFlagDefinitions
      .map(({ key }) => key)
      .filter((key) => probed(key));
  }

  private sectionChanged(section: Section) {
    const flags = (value: Section) =>
      JSON.stringify([
        value.flags.revision,
        value.flags.shutdowns ?? {},
        value.setup,
      ]);
    return flags(section) !== flags(this.section);
  }

  /** Rebuilds the snapshot. When `notify` is set, subscribers hear about a change to any state. */
  private rebuild(notify: boolean) {
    const previous = this.snapshot;
    this.snapshot = this.buildSnapshot();
    if (!notify) return;
    const changed =
      previous.revision !== this.snapshot.revision ||
      featureFlagDefinitions.some(({ key }) => {
        const before = previous.states[key];
        const after = this.snapshot.states[key];
        return (
          before.effective !== after.effective ||
          before.supported !== after.supported ||
          before.syncStatus !== after.syncStatus ||
          before.support.status !== after.support.status ||
          before.support.message !== after.support.message
        );
      });
    if (changed) this.subscribers.notify();
  }

  private buildSnapshot(): FeatureSnapshot {
    const { flags } = this.section;
    const states = {} as Record<FeatureFlagKey, FeatureFlagStateDto>;
    const build = (key: FeatureFlagKey): FeatureFlagStateDto => {
      const existing = states[key];
      if (existing) return existing;
      const definition = featureFlagRegistry[key];
      const dependencies = definition.dependencies.map(build);
      const support = this.supportOf(key, dependencies);
      const supported = isSupportedStatus(support.status);
      const enabled =
        definition.control === 'deployment'
          ? definition.defaultEnabled
          : (flags.values[key] ?? definition.defaultEnabled);
      const sync = this.syncOf(key, enabled, flags);
      const state: FeatureFlagStateDto = Object.freeze({
        key,
        owner: definition.owner,
        revision: flags.revision,
        description: definition.description,
        control: definition.control,
        mutable: definition.control === 'runtime',
        enabled,
        supported,
        support: Object.freeze(support),
        effective:
          enabled &&
          supported &&
          sync.status === 'applied' &&
          dependencies.every((dependency) => dependency.effective),
        syncStatus: sync.status,
        syncErrorCode: sync.errorCode,
        disablePolicy: definition.disablePolicy,
        lifecycle: definition.lifecycle,
        removalCondition: definition.removalCondition,
        dependencies: Object.freeze([...definition.dependencies]),
        conflicts: Object.freeze([...definition.conflicts]),
      });
      states[key] = state;
      return state;
    };
    for (const { key } of featureFlagDefinitions) build(key);
    return Object.freeze({
      revision: flags.revision,
      states: Object.freeze(states),
    });
  }

  /**
   * The feature's own support, or the first unsupported dependency's: Android is unsupported without Docker. A
   * dependency that does not answer is passed on too, and stays supported.
   */
  private supportOf(
    key: FeatureFlagKey,
    dependencies: readonly FeatureFlagStateDto[],
  ): FeatureSupport {
    const own = this.probedSupport.get(key) ?? noProbe;
    if (!isSupportedStatus(own.status)) return { ...own };
    const missing =
      dependencies.find((dependency) => !dependency.supported) ??
      (own.status === 'available'
        ? dependencies.find(
            (dependency) => dependency.support.status === 'unreachable',
          )
        : undefined);
    if (!missing) return { ...own };
    const label = featureFlagRegistry[missing.key].label;
    return {
      status: missing.support.status,
      message: missing.support.message
        ? `Needs ${label}. ${missing.support.message}`
        : `Needs ${label}.`,
    };
  }

  private syncOf(
    key: FeatureFlagKey,
    enabled: boolean,
    flags: PersistedFeatureFlags,
  ): {
    status: FeatureFlagStateDto['syncStatus'];
    errorCode: string | null;
  } {
    if (featureFlagRegistry[key].owner === 'display') {
      // Without an engine no device has a viewer, and nothing sends the state to the sidecar again after a failure.
      const engine = this.probedSupport.get(DOCKER_FEATURE) ?? noProbe;
      if (!isSupportedStatus(engine.status))
        return { status: 'applied', errorCode: null };
      const reported = this.reportedSync.get(key);
      return {
        status:
          reported?.revision === flags.revision ? reported.status : 'pending',
        errorCode: null,
      };
    }
    const shutdown = flags.shutdowns?.[key];
    if (enabled || !shutdown) return { status: 'applied', errorCode: null };
    return {
      status: shutdown.status,
      errorCode:
        shutdown.status === 'failed' ? (shutdown.errorCode ?? null) : null,
    };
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

const setupCompleted = () =>
  new ConflictException(
    errorBody('usage_setup_completed', 'The usage setup is already done.', {
      statusCode: 409,
    }),
  );
