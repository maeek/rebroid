import type {
  AutomationCommand,
  DraftManagementStep,
} from '@rebroid/core/contracts/automations';
import {
  workflowMachineTypes,
  worksOnType,
  type WorkflowMachineType,
} from '@rebroid/core/automation/machine-types';
import { managementAction } from '@rebroid/core/automation/management/find-action';
import type { ChatMessage } from '../../ai-provider/ai-provider-request';
import { isRecord } from '../../common/object-record';
import { textContent } from './automation-ai-message.utils';
import { parseArguments } from './core/arguments';

const CHOOSE_STEPS_TOOL_NAME = 'chooseWorkflowSteps';

/** More would not fit beside each other in the second request of a small model. */
const maxChosenSteps = 40;

/**
 * Asks first which steps the workflow needs. All of them with their input would be too long for one request, and a
 * model finds a field better among few.
 */
export const buildStepChoiceMessages = ({
  request,
  commands,
  managementSteps,
  machineType,
  modelSystemPrompt,
}: {
  /** The request with the open workflow and the answers of the person. */
  request: string;
  commands: readonly AutomationCommand[];
  managementSteps: readonly DraftManagementStep[];
  machineType: WorkflowMachineType | null;
  modelSystemPrompt?: string | null;
}): ChatMessage[] => [
  {
    role: 'system',
    content: [
      'You plan a Rebroid workflow. Choose the steps that it needs from the list. You write it afterwards, when you have seen the input of those steps.',
      `Call ${CHOOSE_STEPS_TOOL_NAME} with their names, at most ${maxChosenSteps}. Include steps that read or list what a later step needs.`,
      'Steps named rebroid.* create, change and delete things in Rebroid and need no machine. The others work on the machine that the workflow runs on.',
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
      'Steps:',
      ...commands.map((command) =>
        stepLine(command, machineType === null && typesOf(command)),
      ),
      ...managementSteps.map((step) => stepLine(step)),
    ].join('\n'),
  },
];

const typesOf = ({ needs }: AutomationCommand) => {
  const types = workflowMachineTypes.filter((type) => worksOnType(type, needs));
  return types.length < workflowMachineTypes.length && types.join(', ');
};

const stepLine = (
  { uses, description }: { uses: string; description: string },
  machines: string | false = false,
) => {
  const facts = [
    machines && `on ${machines}`,
    managementAction(uses)?.losesData && 'can lose data',
  ].filter(Boolean);
  return `${uses}${facts.length > 0 ? ` (${facts.join('; ')})` : ''}: ${description}`;
};

/** The steps that the answer names, among those that were offered. A model without tools names them in its text. */
export const extractChosenSteps = (
  message: ChatMessage,
  offered: readonly string[],
) => {
  const call = message.tool_calls?.find(
    ({ function: { name } }) => name === CHOOSE_STEPS_TOOL_NAME,
  );
  const named = call && parseArguments(call.function.arguments).steps;
  const names = new Set(
    Array.isArray(named)
      ? named.map((step: unknown) => (isRecord(step) ? step.uses : step))
      : textContent(message.content).match(/[a-zA-Z]+(?:\.[a-zA-Z]+)+/g),
  );
  return offered.filter((uses) => names.has(uses)).slice(0, maxChosenSteps);
};

export const chooseStepsTool = () => ({
  type: 'function' as const,
  function: {
    name: CHOOSE_STEPS_TOOL_NAME,
    description: 'Name the steps that the workflow needs.',
    parameters: {
      type: 'object' as const,
      properties: {
        steps: {
          type: 'array',
          items: { type: 'string' },
          description: 'Names from the list, such as rebroid.vm.create.',
        },
      },
      required: ['steps'],
      additionalProperties: false,
    },
  },
});
