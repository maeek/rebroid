import { z } from "zod";
import type { AutomationCommandEditorMetadata } from "../automation/command-registry";
import type {
  AutomationCommandOutputMetadata,
  AutomationDefinition,
} from "../automation/definition";
import { permissionIds } from "../access/permissions";
import { workflowMachineTypes } from "../automation/machine-types";
import { managedKinds } from "../automation/management/action";
import { featureFlagKeys } from "../capabilities/index";
import {
  targetCapabilities,
  workflowTargetKinds,
} from "../automation/target-capabilities";
import {
  isWorkflowInputKey,
  maxWorkflowInputs,
  maxWorkflowInputValueLength,
  workflowInputKeyPattern,
} from "../automation/workflow-inputs";
import {
  AUTOMATION_DRAFT_PROMPT_MAX_LENGTH,
  AUTOMATION_DRAFT_WORKFLOW_MAX_LENGTH,
} from "../automation/yaml-draft";
import { isoDateTimeField, queryInt } from "./fields";
import { named, request } from "./schema";

/** The requests and answers of workflows and their definitions. */

/** Web tells the orchestrator which step the owner of a run may not use, and for want of which permission. */
export const stepRefusalSchema = z.object({
  uses: z.string().regex(/^[\w.-]{1,120}$/),
  permission: z.enum(permissionIds),
});

export const automationLastStatuses = [
  "never_run",
  "success",
  "failed",
  "canceled",
  "running",
] as const;
export type AutomationLastStatus = (typeof automationLastStatuses)[number];

// Fields that runs, schedules and AI requests share

export const automationOwnerIdField = z
  .string()
  .min(1)
  .max(200)
  .meta({ example: "user_123" });

/** The id of a workflow, run, schedule or device. */
export const automationIdField = z.string().min(1).max(120);

export const inputRevisionField = z.int().min(0);

const withinInputLimit = (values: Record<string, unknown>) =>
  Object.keys(values).length <= maxWorkflowInputs;
/** The key of a workflow input. */
export const workflowInputKeyField = z.string().refine(isWorkflowInputKey);

/**
 * The same key, checked by its pattern alone: for a JSON schema that shows the
 * pattern, and for saved values. It also takes `Object.prototype` names.
 */
export const workflowInputKeyPatternField = z
  .string()
  .regex(workflowInputKeyPattern);

export const workflowInputValueField = z
  .string()
  .max(maxWorkflowInputValueLength);

/** A new value replaces a saved secret and null removes it. */
export const workflowSecretChangeField = z
  .string()
  .min(1)
  .max(maxWorkflowInputValueLength)
  .nullable();

/** Plain workflow input values by input key. */
export const workflowInputValuesField = z
  .record(workflowInputKeyField, workflowInputValueField)
  .refine(withinInputLimit);

/** Changes to saved secrets by input key. */
export const workflowSecretChangesField = z
  .record(workflowInputKeyField, workflowSecretChangeField)
  .refine(withinInputLimit)
  .meta({ writeOnly: true });

/** The AI provider and models that a run or a draft may name. */
export const aiModelSelectionFields = {
  providerId: z.string().max(80).optional().meta({ example: "local-ollama" }),
  modelId: z.string().max(120).optional().meta({ example: "qwen2.5vl:7b" }),
  visionProviderId: z
    .string()
    .max(80)
    .optional()
    .meta({ example: "local-ollama" }),
  visionModelId: z
    .string()
    .max(120)
    .optional()
    .meta({ example: "qwen2.5vl:7b" }),
};

export const automationTagSchema = named("AutomationTagDto", {
  name: z.string().meta({ example: "smoke" }),
  color: z.string().meta({ example: "#0ea5e9" }),
});

export const automationTagsInputField = z
  .array(
    request("AutomationTagInputDto", {
      name: z.string().min(1).max(80),
      color: z.string().min(1).max(32),
    }),
  )
  .max(50);

// Answers

/** An object whose fields the orchestrator made, and nobody checks again. */
const objectOf = <T extends object>() => {
  const object: z.ZodType = z.record(z.string(), z.unknown());
  return object as z.ZodType<T>;
};

/**
 * A definition as it is answered, always in the current format. Only what the
 * reader of saved workflows ensures is checked, so that a stricter rule in a
 * later release cannot make a saved workflow unreadable.
 */
const definitionOutline: z.ZodType = z
  .looseObject({
    apiVersion: z.string().meta({ example: "rebroid.io/automation/v3" }),
    kind: z.string().meta({ example: "Workflow" }),
    metadata: z.looseObject({}).meta({
      id: "AutomationDefinitionMetadataDto",
      description:
        "Its name, and optionally its description and its tags, each with a name and a color.",
      example: {
        name: "Prepare app environment",
        tags: [{ name: "smoke", color: "#0ea5e9" }],
      },
    }),
    spec: z.looseObject({ steps: z.array(z.unknown()) }).meta({
      id: "AutomationDefinitionSpecDto",
      description:
        "Its steps, and its inputs: values, objects to pick, and the type of machine the workflow runs on. Without a machine input it runs without a machine.",
    }),
  })
  .meta({ id: "AutomationDefinitionDto" });
export const automationDefinitionSchema =
  definitionOutline as z.ZodType<AutomationDefinition>;

export const workflowMachineRequestSchema = named("WorkflowMachineRequestDto", {
  key: z.string(),
  type: z
    .enum(workflowMachineTypes)
    .meta({ description: "The type of machine the workflow runs on." }),
});

export const changedByAssistantField = z.literal(true).optional().meta({
  description:
    "An AI assistant changed it last, so its runs keep to the rules for assistants. Saving it in the console lifts this.",
});

/** The machines to choose for each run: one, or none for a workflow that runs without a machine. */
const machineInputsField = z.array(workflowMachineRequestSchema);

/** An object to pick for each run. Its value goes with the other inputs, as the JSON text of what names the object. */
export const workflowResourceInputSchema = named("WorkflowResourceInputDto", {
  key: z.string(),
  kind: z.enum(managedKinds),
  required: z.boolean().optional(),
});

const summaryFields = {
  id: z.string(),
  ownerUserId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  machineInputs: machineInputsField,
  tags: z.array(automationTagSchema),
  lastRunAt: isoDateTimeField.nullable(),
  lastRunId: z.string().nullable(),
  lastStatus: z.enum(automationLastStatuses),
  lastError: z.string().nullable(),
  createdAt: isoDateTimeField,
  updatedAt: isoDateTimeField,
  changedByAssistant: changedByAssistantField,
};

export const automationSchema = named("AutomationDto", {
  ...summaryFields,
  configuredSecrets: z.array(z.string()).optional(),
  inputRevision: z.int().optional(),
  definition: automationDefinitionSchema,
  yaml: z.string(),
});
export type Automation = z.output<typeof automationSchema>;

const automationGridRowSchema = named("AutomationGridRowDto", {
  ...summaryFields,
  stepCount: z.int().min(0),
  targetDeviceIds: z.array(z.string()),
  targetVirtualMachines: z
    .array(
      named("ScheduledVirtualMachineDto", {
        hostId: z.string(),
        uuid: z.string(),
      }),
    )
    .meta({ description: "The virtual machines that a schedule runs on." }),
  targetContainerWorkspaces: z
    .array(named("ScheduledContainerWorkspaceDto", { id: z.string() }))
    .meta({
      description: "The container workspaces that a schedule runs on.",
    }),
  targetContainers: z
    .array(
      named("ScheduledContainerDto", {
        name: z.string(),
        hostId: z.string().optional().meta({
          description:
            "The Docker host behind an agent. Left out on Rebroid's own.",
        }),
      }),
    )
    .meta({ description: "The containers that a schedule runs on." }),
});
export type AutomationGridRow = z.output<typeof automationGridRowSchema>;

export const automationsGridFacetsSchema = named("AutomationsGridFacetsDto", {
  tags: z.array(z.string()),
  targetDeviceIds: z.array(z.string()),
});

export const automationsGridPageSchema = named("AutomationsGridPageDto", {
  items: z.array(automationGridRowSchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  facets: automationsGridFacetsSchema,
});
export type AutomationsGridPage = z.output<typeof automationsGridPageSchema>;

const runnableOptionFields = {
  machineInputs: machineInputsField,
  losesData: z
    .array(
      named("WorkflowDataLossDto", {
        uses: z.string(),
        object: z.string().optional().meta({
          description:
            "The name of what the step acts on. Left out when only the run finds it.",
        }),
        machine: z.literal(true).optional().meta({
          description: "The step acts on the machine that the run is on.",
        }),
      }),
    )
    .optional()
    .meta({
      description:
        "The steps whose changes can be gone for good, each object once.",
    }),
  resourceInputs: z.array(workflowResourceInputSchema).optional(),
  inputRevision: z.int().min(0).optional(),
  inputs: z
    .array(
      named("WorkflowValueInputDto", {
        key: z.string(),
        type: z.enum(["text", "secret"]),
        required: z.boolean().optional(),
        default: z
          .string()
          .optional()
          .meta({ description: "Saved default for text inputs only." }),
      }),
    )
    .optional(),
  configuredSecrets: z.array(z.string()).optional(),
  id: z.string(),
  name: z.string(),
};

export const runnableAutomationOptionSchema = named(
  "RunnableAutomationOptionDto",
  runnableOptionFields,
);
export type RunnableAutomationOption = z.output<
  typeof runnableAutomationOptionSchema
>;

export const automationOptionSchema = named("AutomationOptionDto", {
  ...runnableOptionFields,
  description: z.string().nullable(),
  tags: z.array(automationTagSchema),
  topLevelStepCount: z.int().min(0),
});
export type AutomationOption = z.output<typeof automationOptionSchema>;
export type WorkflowDataLoss = NonNullable<
  AutomationOption["losesData"]
>[number];

export const automationValidationSchema = named("AutomationValidationDto", {
  valid: z.boolean(),
  definition: automationDefinitionSchema.nullable(),
  yaml: z.string().nullable(),
  errors: z.array(z.string()),
});
export type AutomationValidation = z.output<typeof automationValidationSchema>;

const losesDataField = z.literal(true).optional().meta({
  description:
    "Set when what the command changes can be gone for good, such as files, saved data or unsaved work.",
});

export const automationCommandSchema = named("AutomationCommandDto", {
  uses: z.string().meta({ example: "android.viewerCommand" }),
  label: z.string().meta({ example: "Viewer command" }),
  description: z
    .string()
    .meta({ example: "Sends a supported viewer control command." }),
  requiredPermissions: z.array(z.string()),
  administratorOnly: z.boolean().meta({
    description:
      "Whether only platform administrators may use this command, because it runs as root in a device that can reach the host.",
  }),
  losesData: losesDataField,
  on: z
    .partialRecord(
      z.enum(workflowTargetKinds),
      z.strictObject({
        description: z.string().optional(),
        losesData: losesDataField,
      }),
    )
    .optional()
    .meta({
      description:
        "What is different on some kinds of target. What is left out there is as everywhere.",
    }),
  needs: z.array(z.enum(targetCapabilities)).meta({
    description:
      "What the command uses of its target. A target that lacks one of these cannot run it.",
  }),
  feature: z.enum(featureFlagKeys).optional().meta({
    description:
      "The feature that does the work of the command, when that is not the target's own. While it is off, the command fails.",
  }),
  inputSchema: objectOf<Record<string, unknown>>(),
  outputs: z.array(objectOf<AutomationCommandOutputMetadata>()),
  editor: objectOf<AutomationCommandEditorMetadata>(),
});
export type AutomationCommand = z.output<typeof automationCommandSchema>;

// Requests

export const automationOwnerQuerySchema = z.strictObject({
  ownerUserId: automationOwnerIdField,
});
export type AutomationOwnerQuery = z.output<typeof automationOwnerQuerySchema>;

/** The filters that workflows, schedules and run history share. */
export const automationGridFilterFields = {
  q: z.string().max(200).optional().meta({ example: "login smoke" }),
  targetDeviceId: z.string().max(255).optional().meta({ example: "app-123" }),
  targetHostId: z.string().max(128).optional().meta({
    description:
      "The libvirt host of the virtual machine whose UUID is in targetDeviceId, or container-engine for the container it names.",
  }),
  sort: z.string().max(200).optional().meta({
    example: "updatedAt:desc,name:asc",
  }),
};

export const automationsGridQuerySchema = z.strictObject({
  ownerUserId: automationOwnerIdField,
  page: queryInt(1, Number.MAX_SAFE_INTEGER).optional(),
  pageSize: queryInt(1, 100).optional(),
  ...automationGridFilterFields,
  tag: z.string().max(48).optional().meta({ example: "smoke" }),
  status: z.enum(automationLastStatuses).optional(),
  lastRun: z.enum(["all", "never", "7d", "30d", "90d"]).optional(),
});
export type AutomationsGridQuery = z.output<typeof automationsGridQuerySchema>;

export const createAutomationSchema = request("CreateAutomationDto", {
  ownerUserId: automationOwnerIdField,
  secretChanges: workflowSecretChangesField.optional().meta({
    description:
      "Set a secret default, or send null to remove it. Omitted keys are preserved.",
    writeOnly: true,
  }),
  inputRevision: inputRevisionField.optional(),
  yaml: z.string().optional().meta({
    description:
      "YAML automation definition. Required unless definition is supplied.",
  }),
  definition: z.record(z.string(), z.unknown()).optional().meta({
    description:
      "A definition in any released format, instead of yaml. It is checked like one.",
  }),
});
export type CreateAutomation = z.output<typeof createAutomationSchema>;

export const updateAutomationSchema = request(
  "UpdateAutomationDto",
  createAutomationSchema.partial().shape,
);
export type UpdateAutomation = z.output<typeof updateAutomationSchema>;

export const validateAutomationYamlSchema = request(
  "ValidateAutomationYamlDto",
  {
    yaml: z
      .string()
      .meta({ example: "apiVersion: rebroid.io/automation/v3\n..." }),
  },
);
export type ValidateAutomationYaml = z.output<
  typeof validateAutomationYamlSchema
>;

export const draftAutomationYamlSchema = request("DraftAutomationYamlDto", {
  ...aiModelSelectionFields,
  prompt: z.string().min(1).max(AUTOMATION_DRAFT_PROMPT_MAX_LENGTH).meta({
    example: "Log in to the app and verify the home screen opens.",
  }),
  machineType: z.enum(workflowMachineTypes).nullable().optional().meta({
    description:
      "What the drafted workflow runs on. Defaults to android. With null the model decides, and the workflow may also run without a machine.",
  }),
  currentYaml: z
    .string()
    .max(AUTOMATION_DRAFT_WORKFLOW_MAX_LENGTH)
    .optional()
    .meta({ description: "The workflow that the request is about." }),
  managementSteps: z
    .array(
      request("DraftManagementStepDto", {
        uses: z.string().max(120),
        description: z.string(),
        inputSchema: z.record(z.string(), z.unknown()),
      }),
    )
    .max(400)
    .optional()
    .meta({
      description:
        "The steps that manage Rebroid and that the account can use, with their input.",
    }),
  allowedTools: z
    .array(z.string().max(120))
    .max(200)
    .optional()
    .meta({ example: ["screen.tap", "android.waitForText"] }),
  clarifications: z
    .array(
      request("DraftAutomationYamlClarificationDto", {
        question: z.string().min(1).max(500).meta({
          example: "Which app package should this workflow launch?",
        }),
        answer: z
          .string()
          .min(1)
          .max(1000)
          .meta({ example: "Use the uploaded app package." }),
      }),
    )
    .max(5)
    .optional(),
});
export type DraftAutomationYaml = z.output<typeof draftAutomationYamlSchema>;
export type DraftManagementStep = NonNullable<
  DraftAutomationYaml["managementSteps"]
>[number];
