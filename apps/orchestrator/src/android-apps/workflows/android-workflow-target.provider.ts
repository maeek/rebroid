import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { externalDefinitionIssue } from '@rebroid/core/automation/device-capabilities';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { machineUnavailable } from '@rebroid/core/automation/schedule-skips';
import {
  ANDROID_APPS_AUTOMATION,
  type AndroidAppsAutomationPort,
} from '../contracts/android-apps-automation.port';
import { machineTypeOf } from '@rebroid/core/automation/workflow-inputs';
import type { EntityManager } from 'typeorm';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  WORKFLOW_TARGETS,
  type AdmitTarget,
  type AdmittedTarget,
  type DeviceTarget,
  type FoundTarget,
  type PreparedTarget,
  type PrepareTarget,
  type WorkflowTargetProvider,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { ExternalAndroidDevicesService } from '../external/devices/external-android-devices.service';
import { androidWorkflowTarget } from './android-workflow-target';
import {
  AndroidTargetPreparationService,
  type AutomationTargetPreparationPhase,
} from './android-target-preparation.service';
import { managedRuntimeKey } from './managed-runtime-key';

const preparationMessages: Record<AutomationTargetPreparationPhase, string> = {
  'checking-target': 'Checking the app and profile.',
  'starting-app': 'Starting the app with the selected profile.',
  'waiting-for-android': 'Waiting for Android to be ready.',
  'connecting-device': 'Connecting the remembered device.',
};

const externalDevicesFeature = 'feature.external-devices';

/** Why an external device cannot take a run that a managed one could. */
const externalRefusal = (
  { profileName, profileMode, startIfNeeded }: DeviceTarget,
  definition: AutomationDefinition,
) => {
  if (profileName || profileMode || startIfNeeded)
    return 'External devices require a verified connection and do not accept startup or profile options.';
  // The engine refuses a workflow for another type of machine, and says so.
  return machineTypeOf(definition) === 'android'
    ? externalDefinitionIssue(definition)
    : undefined;
};

/** Runs workflows on managed and external Android devices. */
@Injectable()
export class AndroidWorkflowTargetProvider implements WorkflowTargetProvider<DeviceTarget> {
  readonly kind = 'device';
  readonly noun = 'a device';
  readonly feature = 'feature.android';
  readonly featureOffMessage = machineUnavailable.androidOff;

  constructor(
    @Inject(WORKFLOW_TARGETS) registry: WorkflowTargetsPort,
    @Inject(ANDROID_APPS_AUTOMATION)
    private readonly apps: AndroidAppsAutomationPort,
    private readonly devices: AndroidTargetPreparationService,
    private readonly features: FeatureFlagsService,
    private readonly external: ExternalAndroidDevicesService,
  ) {
    registry.register(this);
  }

  async admit({
    target,
    ownerUserId,
    definition,
  }: AdmitTarget<DeviceTarget>): Promise<AdmittedTarget> {
    const device = await this.apps.getAutomationDevice?.(target.id);
    if (device?.kind !== 'external') return {};
    this.features.assertEnabled(externalDevicesFeature);
    if (device.ownerUserId !== ownerUserId)
      throw new NotFoundException('Target device was not found.');
    const refusal = externalRefusal(target, definition);
    if (refusal) throw new BadRequestException(refusal);
    return {
      targetKind: 'external',
      ...(target.attachmentId && { targetAttachmentId: target.attachmentId }),
    };
  }

  async prepare({
    onPhase,
    ...request
  }: PrepareTarget<DeviceTarget>): Promise<PreparedTarget> {
    const prepared = await this.devices.prepareTarget({
      ...request,
      onPreparationPhase:
        onPhase &&
        ((phase, profile) =>
          onPhase({
            phase,
            message: preparationMessages[phase],
            data: profile,
          })),
    });
    const held = androidWorkflowTarget(
      this.apps,
      prepared,
      request.target.attachmentId,
    );
    if (prepared.target.kind !== 'external') return held;
    return {
      ...held,
      confirm: async (signal) => {
        await prepared.authorizeTarget?.(signal);
        await this.devices.assertStillCurrent(prepared.target, signal);
      },
    };
  }

  async find({ id }: DeviceTarget, ownerUserId: string): Promise<FoundTarget> {
    const device = await this.owned(id, ownerUserId);
    if (device.kind !== 'external') return {};
    return {
      feature: externalDevicesFeature,
      attachment: {
        id: device.attachmentId,
        connectsForRuns: device.unattendedConnect === true,
      },
      refusalOf: ({ target, definition }) =>
        target.kind === 'device'
          ? externalRefusal(target, definition)
          : undefined,
    };
  }

  readAttachment(
    transaction: EntityManager,
    targetId: string,
    ownerUserId: string,
  ) {
    return this.external.readOwnedAttachmentId(
      transaction,
      targetId,
      ownerUserId,
    );
  }

  async assertSameRuntime(
    { id }: DeviceTarget,
    ownerUserId: string,
    runtimeKey: string,
  ) {
    const device = await this.owned(id, ownerUserId);
    if (device.kind === 'external')
      throw new NotFoundException('Managed target not found.');
    const target = await this.apps.captureAutomationTarget(
      device,
      AbortSignal.timeout(10_000),
    );
    if (target.kind === 'external' || managedRuntimeKey(target) !== runtimeKey)
      throw new ConflictException(
        'The app runtime changed since the shortcut completed.',
      );
  }

  private async owned(id: string, ownerUserId: string) {
    const device = await (this.apps.getAutomationDevice?.(id) ??
      this.apps.get(id));
    if (device.ownerUserId !== ownerUserId)
      throw new NotFoundException(`Device "${id}" was not found.`);
    return device;
  }
}
