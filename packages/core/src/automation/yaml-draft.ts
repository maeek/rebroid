import type { AutomationDefinition } from "./definition";

export const AUTOMATION_DRAFT_PROMPT_MAX_LENGTH = 12_000;
export const AUTOMATION_DRAFT_TIMEOUT_MS = 120_000;
/** The open workflow goes to the model with the request up to this length, and is left out beyond it. */
export const AUTOMATION_DRAFT_WORKFLOW_MAX_LENGTH = 60_000;

export interface AutomationYamlDraft {
  yaml: string;
  definition: AutomationDefinition;
  /** A step lacks a field that it needs, because nobody told the model which object is meant. */
  incomplete?: true;
}

export type AutomationYamlDraftStreamEvent =
  | {
      type: "draft.started";
      message: string;
      data: { maxAttempts: number };
    }
  | {
      type: "draft.model.started";
      message: string;
      data: { providerId: string; modelId: string };
    }
  | {
      type: "draft.phase";
      message: string;
      data: { attempt: number; phase: string };
    }
  | {
      type: "draft.message.delta";
      message: string;
      data: { attempt: number };
    }
  | {
      type: "draft.validation.failed";
      message: string;
      data: { attempt: number };
    }
  | {
      type: "draft.repair.started";
      message: string;
      data: { attempt: number; nextAttempt: number };
    }
  | {
      type: "draft.clarification.requested";
      message: string;
      data: { question: string };
    }
  | {
      type: "draft.completed";
      message: string;
      data: AutomationYamlDraft;
    }
  | {
      type: "draft.failed";
      message: string;
      data: { status: number };
    };
