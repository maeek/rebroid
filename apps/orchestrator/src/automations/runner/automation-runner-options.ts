import type { AssistantMark } from '@rebroid/core/access/assistant-mark';
import type { ShortcutInvocation } from '@rebroid/core/contracts/automation-runs';
import type { AutomationRunTargetKind } from '../entities/automation-run.entity';

export enum AutomationRunStartPolicy {
  RequireRunning = 'require-running',
  StartIfNeeded = 'start-if-needed',
}

export interface AutomationRunTargetOptions {
  apiGrant?: import('../persistence/api-run-receipt').ApiRunGrant;
  /** The AI assistants that wrote or started what runs, so their limits apply. */
  assistant?: AssistantMark;
  inputs?: Record<string, string>;
  /** Inputs that must come in `inputs`, also when they have a default or a saved secret. */
  inputsWithoutDefault?: ReadonlySet<string>;
  shortcutInvocation?: ShortcutInvocation;
  targetDeviceId?: string | null;
  targetKind?: AutomationRunTargetKind;
  /** The libvirt host of a virtual machine, whose UUID is in `targetDeviceId`. */
  targetHostId?: string;
  /** The attachment of an external device, or the id of the container named in `targetDeviceId`. */
  targetAttachmentId?: string | null;
  targetProfileMode?: string | null;
  targetProfileName?: string | null;
  automationTriggerId?: string | null;
  startPolicy?: AutomationRunStartPolicy;
  assertInputBindings?: () => Promise<void>;
  assertWebhookGrant?: () => Promise<void>;
  currentProfileOnly?: boolean;
  /** The last step only shows how the run ended. It is left out when the machine is off, and never fails the run. */
  endsWithPicture?: boolean;
  /** Runs an unsaved definition of the stored workflow once. */
  draftDefinition?: import('@rebroid/core/automation/definition').AutomationDefinition;
}

export type AdmitAutomationTargetWork = <T>(
  operation: () => Promise<T>,
) => Promise<T>;
