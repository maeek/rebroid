import { z } from 'zod';
import type {
  AndroidAutomationApplication,
  AndroidWorkflowAdapters,
} from '../../android-apps/contracts/android-apps-automation.port';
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

export interface AutomationCommandContext extends AndroidWorkflowAdapters {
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
  withTarget?: AutomationTargetExecutor;
  /** The device agent of an AI step chose this command. */
  aiDriven?: boolean;
}

/** The context the engine runs a command with. Only an Android target brings Android's ports. */
export type AutomationCommandRunContext = Omit<
  AutomationCommandContext,
  keyof AndroidWorkflowAdapters
> &
  Partial<AndroidWorkflowAdapters>;

export type AutomationTargetExecutor = <T>(
  signal: AbortSignal | undefined,
  operation: (app: AndroidAutomationApplication) => Promise<T>,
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
  outcome?: AutomationCommandOutcome;
  data?: Record<string, unknown>;
  snapshotMatches?: { snapshotId: string; matches: VisionDetection[] };
}

type AutomationCommandEditorMetadataOverride =
  Partial<AutomationCommandEditorMetadata>;

export interface AutomationCommandDefinition<
  Input extends z.ZodType = z.ZodType,
> {
  uses: string;
  label: string;
  description: string;
  requiredPermissions: PermissionId[];
  schema: Input;
  outputs?: AutomationCommandOutputMetadata[];
  editor?: AutomationCommandEditorMetadataOverride;
  execute: (
    input: z.output<Input>,
    context: AutomationCommandContext,
  ) => Promise<AutomationCommandResult>;
}

/**
 * Checks a command's `execute` input against its schema and widens it for the
 * registry. The registry parses input with `schema` before calling `execute`.
 */
export const defineAutomationCommand = <Input extends z.ZodType>(
  definition: AutomationCommandDefinition<Input>,
): AutomationCommandDefinition => ({
  ...definition,
  execute: definition.execute as AutomationCommandDefinition['execute'],
});

export type { AutomationCommandEditorMetadata };
export type { AutomationCommandOutputMetadata };
