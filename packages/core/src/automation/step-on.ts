import type { WorkflowTargetKind } from "./target-capabilities";

/** What a step does, on every kind of target or on one. */
interface StepFacts {
  description: string;
  /** What it changes can be gone for good, such as files, saved data or unsaved work. */
  losesData?: true;
}

/** A step, with only what is different on some kinds of target under `on`. */
export interface DescribedStep extends StepFacts {
  on?: Partial<Record<WorkflowTargetKind, Partial<StepFacts>>>;
}

/** What a step does on a kind of target. */
export const stepOn = (
  { description, losesData, on }: DescribedStep,
  kind: WorkflowTargetKind,
): StepFacts => {
  const own = on?.[kind];
  return {
    description: own?.description ?? description,
    ...((losesData || own?.losesData) && { losesData: true }),
  };
};
