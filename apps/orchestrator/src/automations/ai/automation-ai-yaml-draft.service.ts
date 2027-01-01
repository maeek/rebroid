import type {
  DraftAutomationYaml,
  DraftManagementStep,
} from '@rebroid/core/contracts/automations';
import {
  visitAutomationSteps,
  type AutomationDefinition,
} from '@rebroid/core/automation/definition';
import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  isOfficialOpenAiProvider,
  modelSupportsTools,
} from '../../ai-provider/ai-provider-request';
import type { OpenAiResponsesHistory } from '../../ai-provider/openai-responses';
import {
  worksOnType,
  type WorkflowMachineType,
} from '@rebroid/core/automation/machine-types';
import {
  AUTOMATION_DRAFT_TIMEOUT_MS,
  type AutomationYamlDraftStreamEvent,
} from '@rebroid/core/automation/yaml-draft';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { AutomationAiChatClientService } from './automation-ai-chat-client.service';
import { sanitizeAiText } from './automation-ai-observation.utils';
import { AutomationAiProviderService } from './automation-ai-provider.service';
import { withoutInventedObjects } from './automation-ai-draft-objects';
import {
  buildStepChoiceMessages,
  chooseStepsTool,
  extractChosenSteps,
} from './automation-ai-step-choice';
import {
  addYamlRepairFeedback,
  assertDraftFits,
  buildYamlDraftMessages,
  draftRequestText,
  extractDraftClarification,
  extractSubmittedYaml,
  requestClarificationTool,
  submitYamlTool,
  yamlRepairMessage,
} from './automation-ai-yaml-draft';

const MAX_DRAFT_ATTEMPTS = 3;

@Injectable()
export class AutomationAiYamlDraftService {
  private readonly logger = new Logger(AutomationAiYamlDraftService.name);

  constructor(
    private readonly providers: AutomationAiProviderService,
    private readonly registry: AutomationCommandRegistryService,
    private readonly definitions: AutomationDefinitionService,
    private readonly chatClient: AutomationAiChatClientService,
  ) {}

  async *draftEvents(
    dto: DraftAutomationYaml,
    options: { abortSignal?: AbortSignal } = {},
  ): AsyncGenerator<AutomationYamlDraftStreamEvent> {
    try {
      yield* this.runDraftEvents(dto, options);
    } catch (error) {
      const message = this.errorMessage(error);
      const status = error instanceof HttpException ? error.getStatus() : 500;
      this.logger.warn(`AI YAML draft failed: ${message}`);
      yield {
        type: 'draft.failed',
        message,
        data: { status },
      };
    }
  }

  private async *runDraftEvents(
    dto: DraftAutomationYaml,
    { abortSignal }: { abortSignal?: AbortSignal },
  ): AsyncGenerator<AutomationYamlDraftStreamEvent> {
    yield {
      type: 'draft.started',
      message: 'Preparing automation draft context.',
      data: { maxAttempts: MAX_DRAFT_ATTEMPTS },
    };
    const { provider, model } = await this.providers.getProvider(
      dto.providerId,
      dto.modelId,
      'planner',
    );
    yield {
      type: 'draft.model.started',
      message: `Using ${provider.label}`,
      data: { providerId: provider.id, modelId: model.id },
    };

    const machineType =
      dto.machineType === undefined ? 'android' : dto.machineType;
    const all = this.availableCommands(machineType, dto.allowedTools);
    const allManagement = dto.managementSteps ?? [];
    if (all.length + allManagement.length === 0) {
      throw new BadRequestException(
        'No automation commands are available for this draft.',
      );
    }
    const deadline = Date.now() + AUTOMATION_DRAFT_TIMEOUT_MS;
    const open = this.openWorkflow(dto.currentYaml);
    const request = draftRequestText(dto);
    const modelSystemPrompt = model.settings.systemPrompt;
    const responsesHistory: OpenAiResponsesHistory | undefined =
      isOfficialOpenAiProvider(provider) ? new WeakMap() : undefined;
    const withTools = modelSupportsTools(model);

    let commands = all;
    let managementSteps: DraftManagementStep[] = [];
    if (allManagement.length > 0) {
      yield {
        type: 'draft.phase',
        message: 'Choosing the steps.',
        data: { attempt: 1, phase: 'choosing' },
      };
      const response = yield* this.chatWithStreamEvents({
        provider,
        model,
        messages: buildStepChoiceMessages({
          request,
          commands: all,
          managementSteps: allManagement,
          machineType,
          modelSystemPrompt,
        }),
        tools: withTools ? [chooseStepsTool(), requestClarificationTool()] : [],
        deadline,
        abortSignal,
        attempt: 1,
        responsesHistory,
      });
      const choice = response.choices?.[0]?.message;
      const question = choice && extractDraftClarification(choice);
      if (question) {
        yield {
          type: 'draft.clarification.requested',
          message: question,
          data: { question },
        };
        return;
      }
      const offered = [...all, ...allManagement].map(({ uses }) => uses);
      const chosen = new Set([
        ...(choice ? extractChosenSteps(choice, offered) : []),
        ...usesOf(open),
      ]);
      managementSteps = allManagement.filter(({ uses }) => chosen.has(uses));
      // Ending and waiting belong to every workflow. Without a choice the steps of the machine stand in, as before.
      commands =
        chosen.size > 0
          ? all.filter(
              ({ uses }) => chosen.has(uses) || uses.startsWith('flow.'),
            )
          : all;
    }
    const offered = [
      ...[...commands, ...managementSteps].map(({ uses }) => uses),
      ...usesOf(open),
    ];
    const messages = buildYamlDraftMessages({
      request,
      machineType,
      commands,
      managementSteps,
      modelSystemPrompt,
    });
    let lastError = 'AI provider did not submit automation YAML.';

    for (let attempt = 1; attempt <= MAX_DRAFT_ATTEMPTS; attempt += 1) {
      yield {
        type: 'draft.phase',
        message:
          attempt === 1
            ? 'Generating workflow YAML.'
            : 'Regenerating workflow YAML with validation feedback.',
        data: { attempt, phase: 'generating' },
      };
      const response = yield* this.chatWithStreamEvents({
        provider,
        model,
        messages,
        tools: withTools ? [submitYamlTool(), requestClarificationTool()] : [],
        deadline,
        abortSignal,
        attempt,
        responsesHistory,
      });
      const message = response.choices?.[0]?.message;
      if (!message) {
        lastError = 'AI provider returned no message.';
        yield {
          type: 'draft.validation.failed',
          message: lastError,
          data: { attempt },
        };
        messages.push(yamlRepairMessage(lastError));
        continue;
      }

      const clarification = extractDraftClarification(message);
      if (clarification) {
        yield {
          type: 'draft.clarification.requested',
          message: clarification,
          data: { question: clarification },
        };
        return;
      }

      const candidate = extractSubmittedYaml(message);
      messages.push(message);
      try {
        yield {
          type: 'draft.phase',
          message: 'Validating generated YAML.',
          data: { attempt, phase: 'validating' },
        };
        if (!candidate) {
          throw new BadRequestException(
            'Response did not include submitted automation YAML.',
          );
        }
        const definition = this.definitions.normalize(
          withoutInventedObjects(this.definitions.readYaml(candidate), open),
          { mayBeIncomplete: true },
        );
        assertDraftFits(definition, machineType, offered);
        const draft = {
          definition,
          yaml: this.definitions.toYaml(definition),
          ...(!this.isComplete(definition) && { incomplete: true as const }),
        };
        yield {
          type: 'draft.completed',
          message: 'Automation draft is ready.',
          data: draft,
        };
        return;
      } catch (error) {
        lastError =
          error instanceof Error ? sanitizeAiText(error.message) : lastError;
        yield {
          type: 'draft.validation.failed',
          message: lastError,
          data: { attempt },
        };
        addYamlRepairFeedback(messages, message, lastError);
        if (attempt === MAX_DRAFT_ATTEMPTS) break;
        yield {
          type: 'draft.repair.started',
          message: 'Asking the model to repair the draft.',
          data: { attempt, nextAttempt: attempt + 1 },
        };
      }
    }

    throw new BadRequestException(
      `AI draft did not produce valid automation YAML: ${lastError}`,
    );
  }

  private async *chatWithStreamEvents({
    provider,
    model,
    messages,
    tools,
    deadline,
    abortSignal,
    attempt,
    responsesHistory,
  }: {
    provider: Parameters<AutomationAiChatClientService['chat']>[0]['provider'];
    model: Parameters<AutomationAiChatClientService['chat']>[0]['model'];
    messages: Parameters<AutomationAiChatClientService['chat']>[0]['messages'];
    tools: Parameters<AutomationAiChatClientService['chat']>[0]['tools'];
    deadline: number;
    abortSignal?: AbortSignal;
    attempt: number;
    responsesHistory?: OpenAiResponsesHistory;
  }): AsyncGenerator<
    AutomationYamlDraftStreamEvent,
    Awaited<ReturnType<AutomationAiChatClientService['chat']>>
  > {
    const pending: AutomationYamlDraftStreamEvent[] = [];
    const scope = new AbortController();
    const signal = abortSignal
      ? AbortSignal.any([abortSignal, scope.signal])
      : scope.signal;
    let releaseProgress: (() => void) | undefined;
    let wake: (() => void) | null = null;
    let finished = false;
    let result: Awaited<
      ReturnType<AutomationAiChatClientService['chat']>
    > | null = null;
    let failure: unknown = null;
    const notify = () => {
      wake?.();
      wake = null;
    };
    const wait = () =>
      new Promise<void>((resolve) => {
        wake = resolve;
      });

    void this.chatClient
      .chat({
        role: 'planner',
        provider,
        model,
        messages,
        tools,
        deadline,
        abortSignal: signal,
        responsesHistory,
        onContentDelta: async (delta) => {
          signal.throwIfAborted();
          const consumed = new Promise<void>((resolve) => {
            releaseProgress = resolve;
          });
          pending.push({
            type: 'draft.message.delta',
            message: delta,
            data: { attempt },
          });
          notify();
          await consumed;
        },
      })
      .then((response) => {
        result = response;
      })
      .catch((error) => {
        failure = error;
      })
      .finally(() => {
        finished = true;
        notify();
      });

    try {
      while (!finished || pending.length > 0) {
        while (pending.length > 0) {
          const event = pending.shift();
          if (event) yield event;
          releaseProgress?.();
          releaseProgress = undefined;
        }
        if (!finished) await wait();
      }
    } finally {
      scope.abort();
      releaseProgress?.();
    }

    if (failure) throw failure;
    if (!result) {
      throw new BadRequestException('AI provider returned no message.');
    }
    return result;
  }

  /** The workflow in the editor. Undefined when it cannot be read, and the model then only sees its text. */
  private openWorkflow(yaml?: string): AutomationDefinition | undefined {
    try {
      return yaml
        ? this.definitions.normalize(this.definitions.readYaml(yaml), {
            mayBeIncomplete: true,
          })
        : undefined;
    } catch {
      return undefined;
    }
  }

  private isComplete(definition: AutomationDefinition) {
    try {
      this.definitions.normalize(definition);
      return true;
    } catch {
      return false;
    }
  }

  private availableCommands(
    machineType: WorkflowMachineType | null,
    allowedTools?: string[],
  ) {
    const allowed =
      allowedTools === undefined ? null : new Set(allowedTools.filter(Boolean));
    return this.registry
      .listCommands()
      .filter(
        ({ uses, needs }) =>
          uses !== 'ai.run' &&
          (machineType === null || worksOnType(machineType, needs)),
      )
      .filter((command) => !allowed || allowed.has(command.uses));
  }

  private errorMessage(error: unknown) {
    if (error instanceof Error) {
      return sanitizeAiText(error.message);
    }
    return 'AI draft generation failed.';
  }
}

const usesOf = (definition?: AutomationDefinition) => {
  const uses: string[] = [];
  if (definition)
    visitAutomationSteps(definition.spec.steps, (step) => {
      if ('uses' in step) uses.push(step.uses);
    });
  return uses;
};
