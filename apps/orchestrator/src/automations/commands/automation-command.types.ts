import { z } from 'zod';
import type { AutomationAiHarnessService } from '../ai/automation-ai-harness.service';
import type { AutomationScreenObservation } from '../vision/automation-vision.types';
import type { VisionDetection } from '../vision/vision-observation';
import type { AutomationOcrExchangeRecorder } from '../vision/automation-ocr.port';
import type {
  AutomationCommandEditorMetadata,
  AutomationCommandOutcome,
  AutomationCommandOutputMetadata,
} from '@rebroid/core/automation/command-registry';
import type { PermissionId } from '@rebroid/core/access/permissions';
import type {
  TargetCapability,
  WorkflowTargetKind,
} from '@rebroid/core/automation/target-capabilities';
import type { ScreenPort } from '../../workflow-targets/contracts/screen-ports';
import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';
import type { PortsFor } from './target-ports';

/** What the engine tells every command, besides the ports of its target. */
export interface AutomationCommandContext {
  aiHarness?: AutomationAiHarnessService;
  runId?: string;
  ownerUserId?: string;
  stepId?: string;
  parentStepId?: string | null;
  path?: string;
  abortSignal?: AbortSignal;
  deadline?: number;
  visionSnapshot?: AutomationScreenObservation;
  privateTextAssertion?: boolean;
  recordOcrExchange?: AutomationOcrExchangeRecorder;
  executeCommand?: AutomationCommandExecutor;
  /** Whether the target of an AI step has what this command needs. */
  canExecute?: (uses: string) => boolean;
  withTarget?: AutomationTargetExecutor;
  /** The device agent of an AI step chose this command. */
  aiDriven?: boolean;
  /** The workflow declares a secret input. */
  hasSecretInput?: boolean;
}

/** Reads the screen while the target is held, for commands that go on without it. */
export type AutomationTargetExecutor = <T>(
  signal: AbortSignal | undefined,
  operation: (screen: ScreenPort) => Promise<T>,
) => Promise<T>;

export type AutomationCommandExecutor = (request: {
  uses: string;
  input: Record<string, unknown>;
  signal?: AbortSignal;
  deadline?: number;
  visionSnapshot?: AutomationScreenObservation;
}) => Promise<AutomationCommandResult>;

export interface AutomationCommandResult {
  summary: string;
  /** `failed` and `unsupported` fail the step. */
  outcome?: AutomationCommandOutcome;
  data?: Record<string, unknown>;
  snapshotMatches?: { snapshotId: string; matches: VisionDetection[] };
}

type AutomationCommandEditorMetadataOverride =
  Partial<AutomationCommandEditorMetadata>;

interface CommandDescription {
  uses: string;
  label: string;
  description: string;
  requiredPermissions: PermissionId[];
  /**
   * What it changes can be gone for good, such as files, saved data or unsaved work: on every kind of target that can
   * run it, or only on those listed.
   */
  losesData?: true | readonly WorkflowTargetKind[];
  outputs?: AutomationCommandOutputMetadata[];
  editor?: AutomationCommandEditorMetadataOverride;
}

export interface AutomationCommandDefinition extends CommandDescription {
  /** What the command uses of its target. Empty when it does not touch it. */
  needs: readonly TargetCapability[];
  schema: z.ZodType;
  execute: (
    input: unknown,
    context: AutomationCommandContext & TargetAdapters,
  ) => Promise<AutomationCommandResult>;
}

/**
 * Checks a command's `execute` against its schema and its needs, and widens it
 * for the registry. The registry parses the input with `schema`, and the step
 * executor hands over the ports of `needs`, before `execute` is called.
 */
export const defineAutomationCommand = <
  Input extends z.ZodType,
  const Needs extends readonly TargetCapability[],
>(
  definition: CommandDescription & {
    needs: Needs;
    schema: Input;
    execute: (
      input: z.output<Input>,
      context: AutomationCommandContext & PortsFor<Needs[number]>,
    ) => Promise<AutomationCommandResult>;
  },
): AutomationCommandDefinition => ({
  ...definition,
  execute: definition.execute as AutomationCommandDefinition['execute'],
});
