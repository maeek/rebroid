import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { externalDefinitionIssue } from '@rebroid/core/automation/device-capabilities';
import { machineUnavailable } from '@rebroid/core/automation/schedule-skips';
import {
  ANDROID_APPS_AUTOMATION,
  type AndroidAppsAutomationPort,
} from '../../android-apps/contracts/android-apps-automation.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  WORKFLOW_TARGETS,
  type AdmitTarget,
  type AdmittedTarget,
  type DeviceTarget,
  type PreparedTarget,
  type PrepareTarget,
  type WorkflowTargetProvider,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { androidWorkflowTarget } from './android-workflow-target';
import { ownedDevice } from './owned-device';
import {
  AutomationRunnerTargetService,
  type AutomationTargetPreparationPhase,
} from './automation-runner-target.service';

const preparationMessages: Record<AutomationTargetPreparationPhase, string> = {
  'checking-target': 'Checking the app and profile.',
  'starting-app': 'Starting the app with the selected profile.',
  'waiting-for-android': 'Waiting for Android to be ready.',
  'connecting-device': 'Connecting the remembered device.',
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
    private readonly devices: AutomationRunnerTargetService,
    private readonly features: FeatureFlagsService,
  ) {
    registry.register(this);
  }

  async find(target: DeviceTarget, ownerUserId: string) {
    await ownedDevice(this.apps, ownerUserId, target.id);
    return target;
  }

  async admit({
    target,
    ownerUserId,
    definition,
  }: AdmitTarget<DeviceTarget>): Promise<AdmittedTarget> {
    const device = await this.apps.getAutomationDevice?.(target.id);
    if (device?.kind !== 'external') return {};
    this.features.assertEnabled('feature.external-devices');
    if (device.ownerUserId !== ownerUserId)
      throw new NotFoundException('Target device was not found.');
    const issue = externalDefinitionIssue(definition);
    if (issue) throw new BadRequestException(issue);
    if (target.profileName || target.profileMode || target.startIfNeeded) {
      throw new BadRequestException(
        'External devices require a verified connection and do not accept startup or profile options.',
      );
    }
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
}
