import type { ShortcutInvocationDto } from '../dto/shortcut-invocation.dto';

export enum AutomationRunStartPolicy {
  RequireRunning = 'require-running',
  StartIfNeeded = 'start-if-needed',
}

export interface AutomationRunTargetOptions {
  apiGrant?: import('../persistence/api-run-receipt').ApiRunGrant;
  inputs?: Record<string, string>;
  shortcutInvocation?: ShortcutInvocationDto;
  targetDeviceId?: string | null;
  targetKind?: 'managed' | 'external';
  targetAttachmentId?: string | null;
  targetProfileMode?: string | null;
  targetProfileName?: string | null;
  automationTriggerId?: string | null;
  startPolicy?: AutomationRunStartPolicy;
  assertInputBindings?: () => Promise<void>;
  assertWebhookGrant?: () => Promise<void>;
  currentProfileOnly?: boolean;
  /** Runs an unsaved definition of the stored workflow once. */
  draftDefinition?: import('@rebroid/core/automation/definition').AutomationDefinition;
}

export type AdmitAutomationTargetWork = <T>(
  operation: () => Promise<T>,
) => Promise<T>;
