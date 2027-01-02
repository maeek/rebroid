import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import { setTimeout } from 'node:timers/promises';
import { externalDefinitionIssue } from '@rebroid/core/automation/target-capabilities';
import { AndroidApplicationStatus } from '../contracts/android-application-status';
import { ApplicationProfileMode } from '../contracts/application-profile-mode';
import {
  ANDROID_APPS_AUTOMATION,
  type AndroidAutomationApplication,
  type ManagedAutomationApplication,
  type AndroidAutomationTarget,
  type AndroidAppsAutomationPort,
} from '../contracts/android-apps-automation.port';
import type {
  DeviceTarget,
  PrepareTarget,
  TargetGrant,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { errorBody } from '../../common/errors/error-body';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { ZONES, type ZonesPort } from '../../zones/contracts/zones.port';

type TargetProfile = {
  profileMode: ApplicationProfileMode;
  profileName: string;
};

export type AutomationTargetPreparationPhase =
  | 'checking-target'
  | 'starting-app'
  | 'waiting-for-android'
  | 'connecting-device';

const matchesProfile = (
  app: ManagedAutomationApplication,
  profile: TargetProfile,
) =>
  app.profileMode === profile.profileMode &&
  (app.profileName || 'default') === profile.profileName;

export type PreparedAutomationTarget = {
  target: AndroidAutomationTarget;
  canUseInternet: boolean;
  defaultAiCapabilities?: string[];
  /** Authorizes the owner and the command again before device work. */
  authorizeTarget: (
    signal?: AbortSignal,
    command?: string,
  ) => Promise<TargetGrant>;
  /** Disconnects a device that preparation connected for this run. */
  release?: () => Promise<void>;
};

type PrepareTargetInput = Omit<
  PrepareTarget<DeviceTarget>,
  'onPhase' | 'workflowName'
> & {
  onPreparationPhase?: (
    phase: AutomationTargetPreparationPhase,
    profile?: TargetProfile,
  ) => Promise<void>;
};

@Injectable()
export class AndroidTargetPreparationService {
  private readonly logger = new Logger(AndroidTargetPreparationService.name);

  constructor(
    @Inject(ANDROID_APPS_AUTOMATION)
    private readonly apps: AndroidAppsAutomationPort,
    private readonly features: FeatureFlagsService,
    @Inject(ZONES)
    private readonly zones: Pick<ZonesPort, 'assertMayUse'>,
  ) {}

  async prepareTarget(
    input: PrepareTargetInput,
  ): Promise<PreparedAutomationTarget> {
    const {
      runId,
      ownerUserId,
      target,
      definition,
      signal: abortSignal,
      onPreparationPhase,
    } = input;
    const targetDeviceId = target.id;
    abortSignal.throwIfAborted();
    // Authorized again with the account and target: Android may have been turned off since the run was queued.
    this.features.assertEnabled('feature.android');
    if (onPreparationPhase) await onPreparationPhase('checking-target');
    abortSignal.throwIfAborted();
    let initial = await (this.apps.getAutomationDevice?.(targetDeviceId) ??
      this.apps.get(targetDeviceId));
    abortSignal.throwIfAborted();
    if (initial.kind === 'external' || target.external) {
      let attachmentId = target.attachmentId;
      let release: (() => Promise<void>) | undefined;
      let reread = false;
      const issue = externalDefinitionIssue(definition, input.needsOf);
      if (
        initial.kind === 'external' &&
        initial.ownerUserId === ownerUserId &&
        !attachmentId &&
        initial.unattendedConnect &&
        !issue
      ) {
        const connection = await this.connectUnattended(input);
        attachmentId = connection.attachmentId;
        if (connection.connected) {
          const connected = connection.attachmentId;
          release = () =>
            this.apps.releaseExternalUnattended!(targetDeviceId, connected);
        }
        reread = true;
      }
      try {
        // Re-read inside the try so a failed read still releases the new attachment.
        if (reread)
          initial = await this.apps.getAutomationDevice!(targetDeviceId);
        return await this.prepareExternal({
          ...input,
          initial,
          attachmentId,
          issue,
          release,
        });
      } catch (error) {
        await release?.().catch((releaseError: unknown) => {
          this.logger.warn(
            `Could not release external device ${targetDeviceId} after preparing automation run ${runId} failed: ${getErrorMessage(releaseError)}`,
          );
        });
        throw error;
      }
    }
    return this.prepareManaged({ ...input, initial });
  }

  /**
   * Connects a remembered external device that was offline when the run was queued.
   * The owner is authorized again, with their open-device and session limits, first.
   */
  private async connectUnattended({
    ownerUserId,
    target: { id: targetDeviceId },
    authorization,
    signal: abortSignal,
    admitWork,
    onPreparationPhase,
  }: PrepareTargetInput) {
    if (
      !this.apps.connectExternalUnattended ||
      !this.apps.releaseExternalUnattended ||
      !this.apps.getAutomationDevice
    )
      throw new ConflictException('External devices are unavailable.');
    if (onPreparationPhase) await onPreparationPhase('connecting-device');
    abortSignal.throwIfAborted();
    const grant = await authorization.authorize(
      { operation: 'connect' },
      abortSignal,
    );
    await authorization.assertWebhookGrant();
    abortSignal.throwIfAborted();
    return admitWork(() =>
      this.apps.connectExternalUnattended!(
        targetDeviceId,
        ownerUserId,
        {
          maxOpenDevices: grant.maxOpenApps,
          maxSessionSeconds: grant.maxSessionSeconds,
        },
        abortSignal,
      ),
    );
  }

  private async prepareExternal({
    initial,
    ownerUserId,
    authorization,
    signal: abortSignal,
    attachmentId,
    issue,
    release,
  }: PrepareTargetInput & {
    initial: AndroidAutomationApplication;
    attachmentId?: string | null;
    issue: ReturnType<typeof externalDefinitionIssue>;
    release?: () => Promise<void>;
  }) {
    if (
      initial.kind !== 'external' ||
      initial.ownerUserId !== ownerUserId ||
      !attachmentId ||
      initial.attachmentId !== attachmentId
    ) {
      throw new ConflictException(
        errorBody(
          'external_adb_attachment_changed',
          'The external device was offline at enqueue or its verified attachment changed.',
        ),
      );
    }
    if (issue) throw new ConflictException(issue);
    const authorize = (signal?: AbortSignal, command?: string) =>
      authorization.authorize(
        { operation: 'attach', attachmentId, ...(command && { command }) },
        signal,
      );
    const permissions = await authorize(abortSignal);
    await authorization.assertWebhookGrant();
    const target = await this.apps.captureAutomationTarget(
      initial,
      abortSignal,
    );
    return {
      target,
      canUseInternet: permissions.canUseInternet,
      ...(permissions.defaultAiCapabilities && {
        defaultAiCapabilities: permissions.defaultAiCapabilities,
      }),
      authorizeTarget: authorize,
      ...(release && { release }),
    };
  }

  private async prepareManaged({
    initial,
    ownerUserId,
    target: requested,
    authorization,
    signal: abortSignal,
    admitWork,
    onPreparationPhase,
  }: PrepareTargetInput & { initial: AndroidAutomationApplication }) {
    if (initial.kind === 'external')
      throw new ConflictException('This operation requires a managed device.');
    const targetDeviceId = requested.id;
    const currentProfileOnly = requested.currentProfileOnly === true;
    const profile: TargetProfile = {
      profileMode: (requested.profileMode ??
        (currentProfileOnly
          ? initial.profileMode
          : ApplicationProfileMode.Persistent)) as ApplicationProfileMode,
      profileName:
        requested.profileName?.trim() ||
        (currentProfileOnly ? initial.profileName : null) ||
        'default',
    };

    const startRequested =
      initial.status !== AndroidApplicationStatus.Running &&
      requested.startIfNeeded === true;
    const profileOverride =
      startRequested &&
      (requested.profileMode ||
        requested.profileName?.trim() ||
        !matchesProfile(initial, profile))
        ? profile
        : undefined;
    const authorize = (
      operation: 'start' | 'attach',
      signal: AbortSignal | undefined = abortSignal,
      command?: string,
    ) =>
      authorization.authorize(
        {
          operation,
          ...(command && { command }),
          profileMode: currentProfileOnly
            ? undefined
            : (profileOverride?.profileMode ?? requested.profileMode),
          profileName: currentProfileOnly
            ? undefined
            : (profileOverride?.profileName ?? requested.profileName),
        },
        signal,
      );
    const initialGrant = await authorize(startRequested ? 'start' : 'attach');
    abortSignal.throwIfAborted();

    const attach = async (ready: ManagedAutomationApplication) => {
      const target = await this.apps.captureAutomationTarget(
        this.assertProfile(ready, profile),
        abortSignal,
      );
      // Startup can keep a run queued while the grant or its capabilities change.
      const { canUseInternet, defaultAiCapabilities } = startRequested
        ? await authorize('attach')
        : initialGrant;
      await authorization.assertWebhookGrant();
      abortSignal.throwIfAborted();
      return {
        target,
        canUseInternet,
        defaultAiCapabilities,
        authorizeTarget: (signal?: AbortSignal, command?: string) =>
          authorize('attach', signal, command),
      };
    };
    const current = await this.apps.get(targetDeviceId);
    abortSignal.throwIfAborted();
    if (current.status === AndroidApplicationStatus.Running)
      return attach(current);
    if (!startRequested) {
      throw new ConflictException(
        'Application must be running before this automation can run.',
      );
    }
    if (!profileOverride && !matchesProfile(current, profile)) {
      throw new ConflictException(
        'Application profile changed before the automation could start it.',
      );
    }

    if (onPreparationPhase) await onPreparationPhase('starting-app', profile);
    await admitWork(async () => {
      const { maxOpenApps, groupIds } = authorization.revocable
        ? await authorize('start')
        : initialGrant;
      await authorization.assertWebhookGrant();
      abortSignal.throwIfAborted();
      this.zones.assertMayUse(
        { userId: ownerUserId, scope: 'owner', groupIds },
        'local',
      );
      return this.apps.start(
        targetDeviceId,
        currentProfileOnly ? { expectedProfile: profile } : profileOverride,
        maxOpenApps,
      );
    });
    abortSignal.throwIfAborted();
    if (onPreparationPhase)
      await onPreparationPhase('waiting-for-android', profile);
    const app = await this.waitForRunningTarget(targetDeviceId, abortSignal);
    return attach(app);
  }

  assertStillCurrent(target: AndroidAutomationTarget, signal: AbortSignal) {
    return this.apps.withAutomationTarget(
      target,
      signal,
      async () => undefined,
    );
  }

  private assertProfile(
    app: ManagedAutomationApplication,
    profile: TargetProfile,
  ) {
    if (!matchesProfile(app, profile)) {
      throw new ConflictException(
        `Application is running with profile "${app.profileName || 'default'}" (${app.profileMode}). Stop it before running automation with profile "${profile.profileName}" (${profile.profileMode}).`,
      );
    }
    return app;
  }

  private async waitForRunningTarget(
    targetDeviceId: string,
    signal: AbortSignal,
  ) {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      const app = await this.apps.get(targetDeviceId);
      signal.throwIfAborted();
      if (app.status === AndroidApplicationStatus.Running) {
        return app;
      }
      if (
        app.status === AndroidApplicationStatus.Error ||
        app.status === AndroidApplicationStatus.Removed ||
        app.status === AndroidApplicationStatus.Removing
      ) {
        throw new ConflictException(
          `Application could not be started for automation run: ${app.statusMessage ?? app.status}.`,
        );
      }
      await setTimeout(1000, undefined, { signal });
    }

    throw new ConflictException(
      'Application did not finish starting before the automation run timeout.',
    );
  }
}
