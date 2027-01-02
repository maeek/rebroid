import { z } from "zod";
import { managedKinds } from "../automation/management/action";
import { managedRefSchema } from "../automation/management/ref";
import { workflowTargetSchema } from "../automation/targets";
import {
  automationGridFilterFields,
  automationIdField,
  automationOwnerIdField,
  inputRevisionField,
  workflowInputValuesField,
} from "./automations";
import { isoDateTimeField, queryInt } from "./fields";
import { named, request } from "./schema";

/** The requests and answers of workflow runs, their events and their history. */

export const automationRunStatuses = [
  "queued",
  "running",
  "success",
  "failed",
  "canceled",
] as const;
export type AutomationRunStatus = (typeof automationRunStatuses)[number];

export const automationRunTriggers = [
  "manual",
  "api",
  "schedule",
  "webhook",
] as const;
export type AutomationRunTrigger = (typeof automationRunTriggers)[number];

export const automationStartPolicies = [
  "require-running",
  "start-if-needed",
] as const;
export type AutomationStartPolicy = (typeof automationStartPolicies)[number];

export const automationRunEventTypes = [
  "run.queued",
  "run.preparing",
  "run.started",
  "run.completed",
  "run.failed",
  "run.canceled",
  "step.started",
  "step.completed",
  "step.failed",
  "step.progress",
  "vision.ocr.exchange",
  "ai.model.started",
  "ai.model.completed",
  "ai.plan.proposed",
  "ai.plan.updated",
  "ai.action.decided",
  "ai.perception.observed",
  "ai.perception.summary",
  "ai.user.message",
  "ai.message.completed",
  "ai.tool.started",
  "ai.tool.arguments",
  "ai.tool.completed",
  "ai.tool.failed",
  "ai.guardrail.triggered",
  "heartbeat",
] as const;
export type AutomationRunEventType = (typeof automationRunEventTypes)[number];

// Fields that requests for a device share

export const profileTargetFields = {
  profileMode: z.enum(["persistent", "temporary"]).nullable().optional(),
  profileName: z
    .string()
    .min(1)
    .max(64)
    .nullable()
    .optional()
    .meta({ example: "default" }),
};

export const startPolicyField = z.enum(automationStartPolicies);

/** The verified connection of an external device. */
export const attachmentIdField = z.uuid();

// Answers

const targetFields = {
  targetDeviceId: z.string(),
  targetKind: z.enum([
    "managed",
    "external",
    "virtual-machine",
    "container-workspace",
    "container",
  ]),
  targetHostId: z.string().optional().meta({
    description:
      "The libvirt host of a virtual machine, whose UUID is in targetDeviceId, or the Docker host of a container behind an agent. Left out for a container on Rebroid's own host.",
  }),
  targetContainerId: z.string().optional().meta({
    description:
      "The id of the container the run is bound to, whose name is in targetDeviceId.",
  }),
};

/** A run without a machine leaves them all out, and never puts another id there. */
const runTargetFields = {
  ...targetFields,
  targetDeviceId: targetFields.targetDeviceId.optional(),
  targetKind: targetFields.targetKind
    .optional()
    .meta({ description: "Left out for a run without a machine." }),
};

export const activeAutomationRunSchema = named("ActiveAutomationRunDto", {
  id: z.string(),
  automationId: z.string(),
  ...runTargetFields,
  status: z.enum(["queued", "running"]),
  createdAt: isoDateTimeField,
  workflowName: z.string().nullable(),
});
export type ActiveAutomationRun = z.output<typeof activeAutomationRunSchema>;

export const busyMachinesQuerySchema = z.strictObject({
  ownerUserId: z.string().min(1).max(128),
  scope: z.enum(["all", "owner"]).default("owner").meta({
    description:
      "`all` for administrators, who also learn which machines the runs of other accounts use.",
  }),
});
export type BusyMachinesQuery = z.output<typeof busyMachinesQuerySchema>;

/** What drives a machine in a run: a workflow or its steps, an assistant over MCP, or Rebroid's own AI agent. */
export const machineRunDrivers = ["workflow", "assistant", "ai-agent"] as const;
export type MachineRunDriver = (typeof machineRunDrivers)[number];

export const busyMachineSchema = named("BusyMachineDto", {
  ...targetFields,
  run: named("BusyMachineRunDto", {
    id: z.string(),
    automationId: z.string(),
    workflowName: z.string().nullable(),
    driver: z.enum(machineRunDrivers),
  })
    .nullable()
    .meta({ description: "Null for the run of another account." }),
});
export type BusyMachine = z.output<typeof busyMachineSchema>;

const stepResultSchema = named("AutomationStepResultDto", {
  stepId: z.string().meta({ example: "wake-device" }),
  uses: z.string().meta({ example: "android.viewerCommand" }),
  parentStepId: z.string().nullable().optional(),
  path: z.string().optional().meta({ example: "steps[0].then[0]" }),
  status: z.enum(["success", "failed", "skipped"]),
  startedAt: isoDateTimeField,
  completedAt: isoDateTimeField,
  // Stored results of earlier releases may lack these two.
  output: z.record(z.string(), z.unknown()).nullable().default(null),
  error: z.string().nullable().default(null),
});
export type AutomationStepResult = z.output<typeof stepResultSchema>;

/** Text on a desktop stays readable at this size, and a picture stays small enough for the answer of an AI's tool. */
export const runPictureMaxSide = 1_280;

export const automationRunPictureQuerySchema = z.strictObject({
  ownerUserId: automationOwnerIdField,
  maxSide: queryInt(320, runPictureMaxSide).optional().meta({
    description:
      "The most pixels on the longer side. A smaller picture stays as it is.",
  }),
});
export type AutomationRunPictureQuery = z.output<
  typeof automationRunPictureQuerySchema
>;

export const automationRunPictureSchema = named("AutomationRunPictureDto", {
  picture: z
    .object({
      stepId: z.string(),
      mimeType: z.string().meta({ example: "image/jpeg" }),
      data: z.string().meta({ description: "The picture in base64." }),
    })
    .nullable()
    .meta({ description: "Null when no step of the run took one." }),
});
export type AutomationRunPicture = z.output<typeof automationRunPictureSchema>;

/** What a run shows in a list. */
const runRowFields = {
  id: z.string(),
  automationId: z.string(),
  trigger: z.enum(automationRunTriggers),
  draft: z.boolean().optional().meta({
    description:
      "True when the run tested unsaved editor changes instead of the saved workflow.",
  }),
  status: z.enum(automationRunStatuses),
  startedAt: isoDateTimeField.nullable(),
  completedAt: isoDateTimeField.nullable(),
  createdAt: isoDateTimeField,
};

const historyFields = {
  ...runRowFields,
  ...runTargetFields,
  targetProfileMode: z.string().nullable(),
  targetProfileName: z.string().nullable(),
  error: z.string().nullable(),
};

/** What became of something that a step of the run created. */
export const createdInRunStates = ["kept", "deleted", "left-behind"] as const;

const createdInRunSchema = named("CreatedInRunDto", {
  stepId: z.string(),
  kind: z.enum(managedKinds),
  ref: managedRefSchema,
  state: z.enum(createdInRunStates),
});
export type CreatedInRun = z.output<typeof createdInRunSchema>;

/** A run that a step of another run started, on one machine of a block or for another workflow. */
const childRunSchema = named("ChildRunDto", {
  ...runRowFields,
  ...runTargetFields,
  stepId: z.string().meta({ description: "The step that started it." }),
  automationName: z.string().nullable().meta({
    description: "Null for a workflow that was deleted since.",
  }),
  error: z.string().nullable(),
});
export type ChildRun = z.output<typeof childRunSchema>;

const runFields = {
  ...historyFields,
  webhookEndpointId: z.string().optional(),
  apiTokenId: z.string().optional().meta({
    description: "The API token that started the run.",
  }),
  automationTriggerId: z.string().nullable(),
  ownerUserId: z.string(),
  targetAttachmentId: z.string().nullable().optional(),
  stepResults: z.array(stepResultSchema),
  parent: z
    .object({
      runId: z.string(),
      stepId: z.string(),
      automationId: z.string(),
    })
    .optional()
    .meta({ description: "The run and the step that started this one." }),
  children: z.array(childRunSchema).optional(),
  created: z.array(createdInRunSchema).optional(),
  cleaningUp: z.boolean().optional().meta({
    description:
      "True while the run does the steps that always run at its end.",
  }),
  failureRequestId: z.string().optional().meta({
    description: "Request ID recorded for a failed service request.",
  }),
  failureCode: z
    .string()
    .optional()
    .meta({ description: "Code recorded for a failed run." }),
  updatedAt: isoDateTimeField,
};

export const automationRunSchema = named("AutomationRunDto", runFields);
export type AutomationRun = z.output<typeof automationRunSchema>;

export const automationRunHistoryRowSchema = named(
  "AutomationRunHistoryRowDto",
  {
    ...historyFields,
    stepCount: z.number(),
    completedSteps: z.number(),
    failedSteps: z.number(),
  },
);
export type AutomationRunHistoryRow = z.output<
  typeof automationRunHistoryRowSchema
>;

export const workflowRunHistoryPageSchema = named("WorkflowRunHistoryPageDto", {
  items: z.array(automationRunHistoryRowSchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  nextCursor: z.string().nullable().meta({
    description: "Pass as cursor to read the next page; null on the last page.",
  }),
});
export type WorkflowRunHistoryPage = z.output<
  typeof workflowRunHistoryPageSchema
>;

export const applicationWorkflowRunPageSchema = named(
  "ApplicationWorkflowRunPageDto",
  {
    items: z.array(
      named("ApplicationWorkflowRunRowDto", {
        ...runRowFields,
        automationName: z.string().nullable(),
        parentRunId: z.string().optional().meta({
          description: "The run that started this one.",
        }),
      }),
    ),
    total: z.number(),
    pageSize: z.number(),
  },
);
export type ApplicationWorkflowRunPage = z.output<
  typeof applicationWorkflowRunPageSchema
>;

export const applicationWorkflowRunSchema = named("ApplicationWorkflowRunDto", {
  ...runFields,
  automationName: z.string().nullable(),
});
export type ApplicationWorkflowRun = z.output<
  typeof applicationWorkflowRunSchema
>;

export const automationRunEventSchema = named("AutomationRunEventDto", {
  id: z.string(),
  runId: z.string(),
  ownerUserId: z.string(),
  sequence: z.number(),
  type: z.enum(automationRunEventTypes),
  stepId: z.string().nullable(),
  parentStepId: z.string().nullable(),
  message: z.string(),
  data: z.record(z.string(), z.unknown()),
  createdAt: isoDateTimeField,
});
export type AutomationRunEvent = z.output<typeof automationRunEventSchema>;

export const automationRunEventPageSchema = named("AutomationRunEventPageDto", {
  events: z.array(automationRunEventSchema),
  nextAfter: z.number().nullable(),
});
export type AutomationRunEventPage = z.output<
  typeof automationRunEventPageSchema
>;

export const adHocAiRunHistorySchema = named("AutomationAiRunHistoryDto", {
  run: automationRunSchema,
  events: z.array(automationRunEventSchema),
});
export type AdHocAiRunHistory = z.output<typeof adHocAiRunHistorySchema>;

export const apiRunReceiptSchema = named("ApiRunReceiptDto", {
  id: z.string().meta({ format: "uuid" }),
});
export type ApiRunReceipt = z.output<typeof apiRunReceiptSchema>;

// Requests

export const shortcutInvocationSchema = request("ShortcutInvocationDto", {
  shortcutId: z.uuid(),
  shortcutRevision: z.int().min(1),
  invocationKey: z.uuid(),
});
export type ShortcutInvocation = z.output<typeof shortcutInvocationSchema>;

export const runAutomationSchema = request("RunAutomationDto", {
  ownerUserId: automationOwnerIdField,
  ...profileTargetFields,
  startPolicy: startPolicyField
    .optional()
    .meta({ description: "Left out, the device must be running." }),
  inputRevision: inputRevisionField.optional(),
  inputs: workflowInputValuesField.optional().meta({ writeOnly: true }),
  useCurrentProfile: z.boolean().optional().meta({
    description:
      "Preserve the current managed profile when starting or attaching.",
  }),
  shortcutInvocation: shortcutInvocationSchema.optional(),
  targetDeviceId: automationIdField
    .nullable()
    .optional()
    .meta({ example: "98a530d6-a45d-466a-9cb4-c023067c4971" }),
  target: workflowTargetSchema.optional().meta({
    description:
      "The machine to run on, instead of targetDeviceId. The attachment, profile and startup fields are for devices only.",
  }),
  attachmentId: attachmentIdField.optional(),
  draftYaml: z.string().max(1_000_000).optional().meta({
    description:
      "Runs this unsaved YAML definition once in place of the stored one. The stored workflow does not change.",
  }),
});
export type RunAutomation = z.output<typeof runAutomationSchema>;

const sha256Field = z.string().regex(/^[0-9a-f]{64}$/);

export const apiRunRequestSchema = request("ApiRunRequestDto", {
  ...runAutomationSchema.shape,
  apiTokenId: z.uuid(),
  deliveryKey: sha256Field.optional(),
  requestDigest: sha256Field.optional(),
});
export type ApiRunRequest = z.output<typeof apiRunRequestSchema>;

/** Begins the workflow id of a run of steps without a stored workflow. */
export const adHocStepAutomationIdPrefix = "ephemeral-step-";

/** The most steps that run together without a stored workflow. */
export const adHocStepLimit = 20;

const adHocStepSchema = z.strictObject({
  uses: z
    .string()
    .max(120)
    .regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/i)
    .meta({ example: "android.tap" }),
  with: z
    .record(z.string(), z.unknown())
    .meta({ example: { x: "5%", y: "5%" } }),
  timeoutMs: z.int().min(1000).max(300_000).optional(),
  onFailure: z.literal("continue").optional().meta({
    description:
      "Goes on with the next step when this one fails. The run does not fail then.",
  }),
});
export type AdHocStep = z.output<typeof adHocStepSchema>;

/** Workflow steps run in order on one machine, without a stored workflow. */
export const runAutomationStepsSchema = request("RunAutomationStepsDto", {
  ownerUserId: automationOwnerIdField,
  targetDeviceId: automationIdField
    .optional()
    .meta({ example: "98a530d6-a45d-466a-9cb4-c023067c4971" }),
  target: workflowTargetSchema.optional().meta({
    description:
      "The machine to run the steps on, instead of targetDeviceId. attachmentId is for devices only.",
  }),
  attachmentId: attachmentIdField.optional(),
  steps: z.array(adHocStepSchema).min(1).max(adHocStepLimit),
  endWithPicture: z.boolean().optional().meta({
    description:
      "Takes a picture after the last step, when the machine has a screen and is running. The run does not fail when there is none.",
  }),
  apiTokenId: automationIdField.optional().meta({
    description:
      "The API token that asked for the run. It is checked again before every step.",
  }),
});
export type RunAutomationSteps = z.output<typeof runAutomationStepsSchema>;

export const automationRunsQuerySchema = z.strictObject({
  ownerUserId: automationOwnerIdField,
  limit: queryInt(1, 100).optional().meta({ example: 50 }),
});
export type AutomationRunsQuery = z.output<typeof automationRunsQuerySchema>;

export const applicationWorkflowScopeSchema = z.strictObject({
  ownerUserId: automationOwnerIdField,
  targetDeviceId: z.string().min(1).max(128),
  targetHostId: z.string().min(1).max(64).optional().meta({
    description:
      "The libvirt host of a virtual machine, whose UUID is in targetDeviceId. Left out for a device.",
  }),
});
export type ApplicationWorkflowScope = z.output<
  typeof applicationWorkflowScopeSchema
>;

export const applicationWorkflowRunsQuerySchema = z.strictObject({
  ...applicationWorkflowScopeSchema.shape,
  page: queryInt(0, 100_000).optional(),
  pageSize: queryInt(1, 100).optional(),
  q: z.string().max(200).optional(),
  automationId: z
    .string()
    .max(120)
    .optional()
    .meta({ description: "Only runs of this workflow." }),
});
export type ApplicationWorkflowRunsQuery = z.output<
  typeof applicationWorkflowRunsQuerySchema
>;

/** A search of run history, which is a body because the matching machines can be many. */
export const workflowRunHistoryQuerySchema = request(
  "WorkflowRunHistoryQueryDto",
  {
    ownerUserId: automationOwnerIdField,
    page: z.int().min(1).optional(),
    pageSize: z.int().min(1).max(100).optional(),
    ...automationGridFilterFields,
    status: z.enum(automationRunStatuses).optional(),
    trigger: z.enum(automationRunTriggers).optional(),
    matchingTargetIds: z.array(z.string().max(128)).optional().meta({
      description: "Visible devices whose display names match the search.",
    }),
    matchingVirtualMachines: z
      .array(
        request("VirtualMachineMatchDto", {
          hostId: z.string().max(128),
          uuid: z.string().max(128),
        }),
      )
      .optional()
      .meta({
        description:
          "Visible virtual machines whose display names match the search.",
      }),
    cursor: z
      .string()
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/)
      .optional()
      .meta({
        description:
          "The nextCursor of the previous page. Pages after the first exclude runs that started later; page is ignored.",
      }),
  },
);
export type WorkflowRunHistoryQuery = z.output<
  typeof workflowRunHistoryQuerySchema
>;
