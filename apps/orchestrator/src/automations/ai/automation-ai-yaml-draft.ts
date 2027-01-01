import type {
  AutomationCommand,
  DraftManagementStep,
} from '@rebroid/core/contracts/automations';
import type { ChatMessage } from '../../ai-provider/ai-provider-request';
import { parseArguments } from './core/arguments';
import {
  AUTOMATION_API_VERSION,
  AUTOMATION_KIND,
  visitAutomationSteps,
  type AutomationCommandOutputMetadata,
  type AutomationDefinition,
} from '@rebroid/core/automation/definition';
import {
  machineTypeNouns,
  machineTypeTargets,
  workflowMachineTypes,
  worksOnType,
  type WorkflowMachineType,
} from '@rebroid/core/automation/machine-types';
import { managementAction } from '@rebroid/core/automation/management/find-action';
import { runContextOutputs } from '@rebroid/core/automation/metadata';
import { stepOn } from '@rebroid/core/automation/step-on';
import { machineTypeOf } from '@rebroid/core/automation/workflow-inputs';
import {
  workflowRunOutputs,
  workflowRunUses,
} from '@rebroid/core/automation/workflow-run-step';
import { objectFieldsOf } from './automation-ai-draft-objects';
import { sanitizeAiText } from './automation-ai-observation.utils';
import { textContent } from './automation-ai-message.utils';

const SUBMIT_YAML_TOOL_NAME = 'submitAutomationYaml';
const REQUEST_CLARIFICATION_TOOL_NAME = 'requestDraftClarification';

const runContextKeys = runContextOutputs.map(({ key, type, description }) => ({
  key,
  type,
  description,
}));

type DraftClarification = { question: string; answer: string };

/** What the model has to know about steps that only a device has. */
const androidGuidance = [
  'Prefer typed commands over android.adbShell. Prefer normalized coordinates when coordinates are necessary.',
  'If a package name is unknown, do not guess it; draft discovery or checks using available package/text/vision commands instead.',
];

/** Without it a model writes a shell line, which the container takes for the name of a program. */
const containerGuidance = [
  'container.exec takes the program and its arguments as a list, for example command: [pg_dump, -U, postgres, shop]. No shell is added: variables, pipes, redirects and wildcards only work when the list starts a shell, for example [sh, -c, "ls /data | wc -l"].',
  'Do not write passwords or other secrets into a command, and do not guess container names. The container is chosen when the workflow runs.',
];

const guidance: Partial<Record<WorkflowMachineType, string[]>> = {
  android: androidGuidance,
  docker: containerGuidance,
};

const managementGuidance = [
  'Steps named rebroid.* create, change and delete things in Rebroid. They need no machine.',
  'Their fields listed under "objects" name one object of that kind, or a list of them. Fill such a field from an output of an earlier step that made or listed the object: {$ref: {source: stepOutput, stepId, outputKey}}. Inside a repeat with forEach, one entry of the list is {$ref: {source: stepOutput, stepId: <the repeat>, outputKey: item}}.',
  'You do not know any ids. An object that no earlier step returns and that the open workflow does not name stays unknown: leave its field out, and the person chooses it in the editor. Never write an id, a UUID or a placeholder.',
  'A step that the catalog marks with losesData must not take its object from an input of the workflow.',
  'Remove what the workflow only needs while it runs in a last step of type: always, with steps. It also runs after a failure.',
];

const blockGuidance = [
  'type: repeat can go through a list instead of counting: forEach: {items: {source: stepOutput, stepId, outputKey}, where: [{key, operator, value}], limit} with maxIterations. Its steps read the entry with outputKey: item, and a field that the catalog lists under entries with outputKey: item.<field>.',
  'type: machines runs its steps on other machines, one after another: machineType, on: {source: stepOutput, stepId, outputKey} for a machine or a list of machines from an earlier step, and steps. Blocks of this type do not nest.',
];

/** What the workflow may run on: the type that is chosen in the editor, or whatever the request needs. */
const machineGuidance = (machineType: WorkflowMachineType | null) =>
  machineType === null
    ? [
        `When a step needs a machine, declare exactly one machine input first in spec.inputs: {key: machine, type: <one of ${workflowMachineTypes.join(', ')}>, required: true}. Every such step has to work on that type. Without such a step, declare no machine input.`,
        'The machine input names the kind of machine; never use it as a value.',
      ]
    : [
        `Declare exactly this input first in spec.inputs: {key: machine, type: ${machineType}, required: true}. It names the kind of machine; never use it as a value.`,
      ];

/** Guidance for a type goes along only where the draft may have its steps. */
const stepGuidance = (
  machineType: WorkflowMachineType | null,
  commands: readonly AutomationCommand[],
) => {
  if (machineType) return guidance[machineType] ?? [];
  const has = (prefix: string) =>
    commands.some(({ uses }) => uses.startsWith(prefix));
  return [
    ...(has('android.') ? androidGuidance : []),
    ...(has('container.') ? containerGuidance : []),
  ];
};

/** What the person asked for, for both requests to the model. */
export const draftRequestText = ({
  prompt,
  currentYaml,
  clarifications,
}: {
  prompt: string;
  currentYaml?: string;
  clarifications?: DraftClarification[];
}) =>
  [
    `Draft request:\n${prompt.trim()}`,
    '',
    clarificationText(clarifications),
    ...(currentYaml
      ? [
          '',
          'The workflow that is open in the editor. Change it as requested and keep the rest, including step ids. Write a new one only when the request describes another workflow.',
          currentYaml,
        ]
      : []),
  ].join('\n');

export const buildYamlDraftMessages = ({
  request,
  machineType,
  commands,
  managementSteps = [],
  modelSystemPrompt,
}: {
  request: string;
  machineType: WorkflowMachineType | null;
  commands: AutomationCommand[];
  managementSteps?: DraftManagementStep[];
  modelSystemPrompt?: string | null;
}): ChatMessage[] => [
  {
    role: 'system',
    content: [
      `You generate Rebroid workflow YAML drafts${machineType ? ` for ${machineTypeNouns[machineType]}` : ''}.`,
      'Return one complete automation definition by calling submitAutomationYaml.',
      `If one missing detail blocks a runnable draft, ask exactly one concise question by calling ${REQUEST_CLARIFICATION_TOOL_NAME}. Do not ask broad preference questions.`,
      `Use apiVersion ${AUTOMATION_API_VERSION} and kind ${AUTOMATION_KIND}.`,
      ...machineGuidance(machineType),
      'Use concrete available command steps and control steps; do not use ai.run.',
      ...stepGuidance(machineType, commands),
      ...(managementSteps.length > 0
        ? [...managementGuidance, ...blockGuidance]
        : []),
      'Every action step must use one of the available command uses and satisfy its input schema.',
      'Control steps are available as type: condition, type: switch, type: repeat, and type: ref (jump back to an earlier step or enclosing block by target, at most maxJumps times, then continue).',
      'Condition expressions use groups[].conditions[] with value refs: {source: literal, value}, {source: runContext, key}, or {source: stepOutput, stepId, outputKey}.',
      'For a scalar command input, an earlier output of the same type can be passed as {$ref: {source: stepOutput, stepId, outputKey}}. Use only listed outputs and keep shell command inputs literal.',
      'Use earlier steps in the current scope. Outputs of nested branches are unavailable outside their branch.',
      'Good draft shape: metadata has a short name and description; spec.inputs starts with the machine if there is one; spec.steps use stable ids; waits/checks have explicit timeouts when supported.',
      `Bad draft shape: ${machineType === 'android' ? 'guessed package names, raw pixel coordinates, ' : ''}ai.run steps, unsupported command uses, or references to outputs not listed in the command catalog.`,
      modelSystemPrompt,
    ]
      .filter(Boolean)
      .join('\n'),
  },
  {
    role: 'user',
    content: [
      request,
      '',
      'Available commands as JSON:',
      JSON.stringify([
        ...commandCatalog(commands, machineType),
        ...managementSteps.map(managementEntry),
      ]),
      '',
      `Available runContext keys as JSON: ${JSON.stringify(runContextKeys)}`,
      'Submit only YAML through the submitAutomationYaml tool.',
    ].join('\n'),
  },
];

export const extractSubmittedYaml = (message: ChatMessage) => {
  const toolCall = message.tool_calls?.find(
    (call) => call.function.name === SUBMIT_YAML_TOOL_NAME,
  );
  if (toolCall) {
    const args = parseArguments(toolCall.function.arguments);
    return typeof args.yaml === 'string' && args.yaml.trim()
      ? args.yaml.trim()
      : null;
  }

  const content = textContent(message.content).trim();
  if (!content) return null;
  const fenced = content.match(/```(?:ya?ml)?\s*([\s\S]*?)```/i);
  return (fenced?.[1] ?? content).trim();
};

export const extractDraftClarification = (message: ChatMessage) => {
  const toolCall = message.tool_calls?.find(
    (call) => call.function.name === REQUEST_CLARIFICATION_TOOL_NAME,
  );
  if (!toolCall) return null;
  const args = parseArguments(toolCall.function.arguments);
  return typeof args.question === 'string' && args.question.trim()
    ? sanitizeAiText(args.question, 500)
    : null;
};

export const addYamlRepairFeedback = (
  messages: ChatMessage[],
  message: ChatMessage,
  lastError: string,
) => {
  if (!message.tool_calls?.length) {
    messages.push(yamlRepairMessage(lastError));
    return;
  }
  for (const call of message.tool_calls) {
    messages.push({
      role: 'tool',
      tool_call_id: call.id,
      content:
        call.function.name === SUBMIT_YAML_TOOL_NAME
          ? `Invalid automation YAML: ${lastError}`
          : `Unsupported draft tool call "${call.function.name}". Submit corrected YAML with ${SUBMIT_YAML_TOOL_NAME}.`,
    });
  }
};

export const yamlRepairMessage = (lastError: string): ChatMessage => ({
  role: 'user',
  content: `The submitted automation YAML was invalid: ${lastError}\nSubmit a corrected complete YAML automation using ${SUBMIT_YAML_TOOL_NAME}.`,
});

/** Refuses a draft for another type of machine or with a step that was neither offered nor in the open workflow. */
export const assertDraftFits = (
  definition: AutomationDefinition,
  machineType: WorkflowMachineType | null,
  offered: readonly string[],
) => {
  if (machineType && machineTypeOf(definition) !== machineType)
    throw new Error(`The machine input must have the type ${machineType}.`);
  const allowed = new Set(offered);
  visitAutomationSteps(definition.spec.steps, (step) => {
    if (!('uses' in step)) return;
    if (step.uses === 'ai.run' && !allowed.has(step.uses)) {
      throw new Error(
        'Drafted automations must use concrete steps instead of ai.run.',
      );
    }
    if (!allowed.has(step.uses)) {
      throw new Error(
        `Draft uses unavailable automation command "${step.uses}".`,
      );
    }
  });
};

export const submitYamlTool = () => ({
  type: 'function' as const,
  function: {
    name: SUBMIT_YAML_TOOL_NAME,
    description: 'Submit the final Rebroid automation YAML draft.',
    parameters: {
      type: 'object' as const,
      properties: {
        yaml: {
          type: 'string',
          description: `Complete ${AUTOMATION_API_VERSION} ${AUTOMATION_KIND} YAML.`,
        },
        notes: {
          type: 'string',
          description: 'Brief implementation notes for the draft.',
        },
      },
      required: ['yaml'],
      additionalProperties: false,
    },
  },
});

export const requestClarificationTool = () => ({
  type: 'function' as const,
  function: {
    name: REQUEST_CLARIFICATION_TOOL_NAME,
    description:
      'Ask one concise user-facing question when a missing detail blocks a runnable automation draft.',
    parameters: {
      type: 'object' as const,
      properties: {
        question: {
          type: 'string',
          description:
            'One concise question that the user can answer to continue drafting.',
        },
      },
      required: ['question'],
      additionalProperties: false,
    },
  },
});

const clarificationText = (clarifications?: DraftClarification[]) => {
  const items = (clarifications ?? []).map(
    (item) =>
      `Q: ${sanitizeAiText(item.question, 500)}\nA: ${sanitizeAiText(item.answer, 1000)}`,
  );
  return items.length === 0
    ? 'Clarifications: none.'
    : ['Clarifications already answered:', ...items].join('\n');
};

const commandCatalog = (
  commands: AutomationCommand[],
  machineType: WorkflowMachineType | null,
) =>
  commands.map((command) => ({
    uses: command.uses,
    label: command.label,
    description: machineType
      ? stepOn(command, machineTypeTargets[machineType]).description
      : command.description,
    ...(!machineType && {
      machineTypes: workflowMachineTypes.filter((type) =>
        worksOnType(type, command.needs),
      ),
    }),
    inputSchema: command.inputSchema,
    inputDefaults: command.editor.inputDefaults,
    outputs: outputEntries(command.outputs),
  }));

const managementEntry = ({
  uses,
  description,
  inputSchema,
}: DraftManagementStep) => {
  const action = managementAction(uses);
  return {
    uses,
    description,
    ...(action?.losesData && { losesData: true }),
    inputSchema,
    ...objectFieldsOf(uses),
    outputs: outputEntries(
      uses === workflowRunUses ? workflowRunOutputs : (action?.outputs ?? []),
    ),
  };
};

const outputEntries = (outputs: readonly AutomationCommandOutputMetadata[]) =>
  outputs.map(({ key, type, kind, item, description }) => ({
    key,
    type,
    ...(kind && { kind }),
    ...(item && {
      entries: typeof item === 'string' ? item : item.map(({ key }) => key),
    }),
    description,
  }));
