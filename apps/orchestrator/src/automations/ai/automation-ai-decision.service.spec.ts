import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import type {
  AutomationAiProvider,
  AutomationAiProviderModel,
} from '../../ai-provider/contracts/ai-provider';
import { AutomationAiDecisionService } from './automation-ai-decision.service';
import type { AutomationAiHarnessContext } from './automation-ai.types';
import { devicePlanSchema, devicePlanTool } from './automation-ai-plan';
import { DeviceAgentRunState } from './automation-device-agent-run-state';
import { createTargetSession } from './automation-device-target-session';
import { DEVICE_DECISION_TOOL_NAME } from './core/device-decision';
import {
  buildDeviceDecisionTool,
  deviceDecisionJsonSchema,
  nativeDeviceDecisionJsonSchema,
} from './core/device-decision-schema';

type EmittedEvent = {
  type: string;
  message: string;
  data: Record<string, unknown>;
};

const provider: AutomationAiProvider = {
  id: 'provider',
  label: 'Provider',
  kind: 'openai-compatible',
  protocol: 'openai-chat-completions',
  serverFlavor: 'auto',
  baseUrl: 'http://localhost:8080/v1',
  enabled: true,
  models: [],
};

const model: AutomationAiProviderModel = {
  id: 'controller',
  label: 'Controller',
  roles: ['controller', 'planner'],
  settings: { thinkingMode: 'bounded' },
  enabled: true,
  defaultFor: ['controller', 'planner'],
};

const toolResponse = (name: string, args: unknown) => ({
  choices: [
    {
      message: {
        role: 'assistant' as const,
        content: null,
        tool_calls: [
          {
            id: 'call',
            type: 'function' as const,
            function: { name, arguments: JSON.stringify(args) },
          },
        ],
      },
    },
  ],
  generation: { reasoningPresent: true, finishReason: 'tool_calls' },
});

const textResponse = (content: string) => ({
  choices: [{ message: { role: 'assistant' as const, content } }],
});

const keyDecision = {
  kind: 'act',
  snapshotId: 'screen-1',
  intent: 'Go back',
  expectedOutcome: 'Previous screen',
  action: { type: 'key', key: 'BACK' },
};

const setup = (
  responses: unknown[],
  { markedImage = false }: { markedImage?: boolean } = {},
) => {
  const chat = vi.fn();
  for (const response of responses) chat.mockResolvedValueOnce(response);
  const emitted: EmittedEvent[] = [];
  const events = {
    emitWhileRunning: vi.fn(async (event: EmittedEvent) => {
      emitted.push(event);
    }),
  };
  const service = new AutomationAiDecisionService(
    { chat } as never,
    events as never,
  );
  const shown = { identity: () => 'run-1' };
  const state = new DeviceAgentRunState(createTargetSession(shown), {
    plannerText: 'snapshotId=screen-1',
    observation: {
      snapshotId: 'screen-1',
      detections: [],
      candidates: [],
      markedScreenshotId: 'som-screen-1',
      ...(markedImage
        ? { markedImage: { dataUrl: 'data:image/jpeg;base64,MARKED' } }
        : {}),
    },
  } as never);
  const context = {
    runId: 'run-1',
    ownerUserId: 'user-1',
    stepId: 'step-1',
    screen: shown,
    executeCommand: vi.fn(),
    withTarget: vi.fn(),
  } as unknown as AutomationAiHarnessContext;
  return { service, chat, emitted, state, context };
};

const turn = (
  base: ReturnType<typeof setup>,
  overrides: {
    provider?: AutomationAiProvider;
    model?: AutomationAiProviderModel;
    terminalOnly?: boolean;
  } = {},
) => ({
  input: {
    prompt: 'Open settings',
    maxActions: 5,
    timeoutMs: 60_000,
    clientMessageId: 'msg-1',
  },
  context: base.context,
  provider: overrides.provider ?? provider,
  model: overrides.model ?? model,
  deadline: Date.now() + 10_000,
  state: base.state,
  capabilities: [],
  withheld: { unclear: [], notAllowed: [] },
  terminalOnly: overrides.terminalOnly ?? false,
});

const userText = (call: unknown[]) => {
  const { messages } = call[0] as {
    messages: Array<{ role: string; content: unknown }>;
  };
  const content = messages.at(-1)?.content;
  return typeof content === 'string' ? content : JSON.stringify(content);
};

describe('AutomationAiDecisionService', () => {
  describe('requestDecision', () => {
    it('requests a tool-call decision and reports the completed model turn', async () => {
      const base = setup([
        toolResponse(DEVICE_DECISION_TOOL_NAME, keyDecision),
      ]);

      const decision = await base.service.requestDecision(turn(base));

      expect(decision).toEqual(keyDecision);
      expect(base.chat).toHaveBeenCalledTimes(1);
      const request = base.chat.mock.calls[0][0];
      expect(request.tools).toEqual([buildDeviceDecisionTool(false)]);
      expect(request).not.toHaveProperty('responseFormat');
      expect(request.model).toBe(model);
      expect(userText(base.chat.mock.calls[0])).toContain(
        '- Remaining action attempts: 5.',
      );
      expect(base.emitted).toEqual([
        expect.objectContaining({
          type: 'ai.model.completed',
          message: 'Controller turn completed.',
          data: expect.objectContaining({
            providerId: 'provider',
            modelId: 'controller',
            attempt: 1,
            reasoningPresent: true,
          }),
        }),
      ]);
    });

    it('uses a JSON schema response format for structured-output models', async () => {
      const base = setup([textResponse(JSON.stringify(keyDecision))]);
      const structured = {
        ...model,
        capabilities: { structuredOutput: true },
      } as AutomationAiProviderModel;

      await base.service.requestDecision(turn(base, { model: structured }));

      const request = base.chat.mock.calls[0][0];
      expect(request.tools).toEqual([]);
      expect(request.responseFormat).toEqual({
        type: 'json_schema',
        name: 'device_decision',
        schema: deviceDecisionJsonSchema,
      });
    });

    it('uses the native Ollama schema without the decision envelope', async () => {
      const base = setup([textResponse(JSON.stringify(keyDecision))]);
      const structured = {
        ...model,
        capabilities: { structuredOutput: true },
      } as AutomationAiProviderModel;

      await base.service.requestDecision(
        turn(base, {
          model: structured,
          provider: { ...provider, protocol: 'ollama-native-chat' },
        }),
      );

      const request = base.chat.mock.calls[0][0];
      expect(request.responseFormat.schema).toBe(
        nativeDeviceDecisionJsonSchema,
      );
      expect(request.messages[0].content).toContain(
        'Submit exactly one DeviceDecision.',
      );
    });

    it('rejects models without structured output or tool calling before calling the provider', async () => {
      const base = setup([]);
      const plain = {
        ...model,
        capabilities: { tools: false },
      } as AutomationAiProviderModel;

      await expect(
        base.service.requestDecision(turn(base, { model: plain })),
      ).rejects.toThrow(
        new BadRequestException(
          'The controller model requires structured output or tool calling.',
        ),
      );
      expect(base.chat).not.toHaveBeenCalled();
    });

    it('retries an invalid decision with feedback and thinking disabled', async () => {
      const base = setup([
        textResponse('I will press back.'),
        toolResponse(DEVICE_DECISION_TOOL_NAME, keyDecision),
      ]);

      const decision = await base.service.requestDecision(turn(base));

      expect(decision).toEqual(keyDecision);
      expect(base.chat).toHaveBeenCalledTimes(2);
      expect(base.chat.mock.calls[0][0].model.settings.thinkingMode).toBe(
        'bounded',
      );
      expect(base.chat.mock.calls[1][0].model.settings.thinkingMode).toBe(
        'disabled',
      );
      expect(userText(base.chat.mock.calls[1])).toContain(
        '- Previous decision rejected: Provider returned no device decision JSON. Return a corrected decision.',
      );
      expect(base.emitted.map(({ type }) => type)).toEqual([
        'ai.model.completed',
        'ai.guardrail.triggered',
        'ai.model.completed',
      ]);
      expect(base.emitted[1]).toMatchObject({
        message: 'Provider returned no device decision JSON.',
        data: {
          attempt: 1,
          reasoningPresent: false,
          clientMessageId: 'msg-1',
        },
      });
    });

    it('throws the last validation error after exhausting attempts', async () => {
      const base = setup([textResponse('nope'), textResponse('{broken')]);

      await expect(base.service.requestDecision(turn(base))).rejects.toThrow(
        BadRequestException,
      );
      expect(base.chat).toHaveBeenCalledTimes(2);
      expect(
        base.emitted.filter(({ type }) => type === 'ai.guardrail.triggered'),
      ).toHaveLength(2);
    });

    it('treats a response without a message as invalid and retries', async () => {
      const base = setup([{ choices: [] }, { choices: [] }]);

      await expect(base.service.requestDecision(turn(base))).rejects.toThrow(
        'Provider returned no controller message.',
      );
      expect(userText(base.chat.mock.calls[1])).toContain(
        'Previous decision rejected: Provider returned no controller message.',
      );
      // Missing messages do not emit guardrail events.
      expect(base.emitted.map(({ type }) => type)).toEqual([
        'ai.model.completed',
        'ai.model.completed',
      ]);
    });

    it('attaches the marked screenshot for vision-capable models and signals terminal turns', async () => {
      const base = setup(
        [toolResponse(DEVICE_DECISION_TOOL_NAME, keyDecision)],
        { markedImage: true },
      );
      const vision = {
        ...model,
        capabilities: { vision: true },
      } as AutomationAiProviderModel;

      await base.service.requestDecision(
        turn(base, { model: vision, terminalOnly: true }),
      );

      const { messages } = base.chat.mock.calls[0][0];
      const content = messages.at(-1).content;
      expect(content).toEqual([
        { type: 'text', text: expect.any(String) },
        {
          type: 'image_url',
          image_url: { url: 'data:image/jpeg;base64,MARKED' },
        },
      ]);
      expect(content[0].text).toContain(
        '- No more actions are available. Return finish or ask_user.',
      );
    });

    it('keeps the controller prompt text-only for models without vision', async () => {
      const base = setup(
        [toolResponse(DEVICE_DECISION_TOOL_NAME, keyDecision)],
        { markedImage: true },
      );
      const textOnly = {
        ...model,
        roles: ['controller'],
      } as AutomationAiProviderModel;

      await base.service.requestDecision(turn(base, { model: textOnly }));

      const { messages } = base.chat.mock.calls[0][0];
      expect(typeof messages.at(-1).content).toBe('string');
    });
  });

  describe('updatePlan', () => {
    const subgoals = [
      { id: 'open', goal: 'Open settings', successEvidence: 'Settings shown' },
    ];

    it('proposes the initial plan from a planner tool call', async () => {
      const base = setup([toolResponse('submit_device_plan', { subgoals })]);

      await base.service.updatePlan(turn(base));

      const request = base.chat.mock.calls[0][0];
      expect(request.role).toBe('planner');
      expect(request.tools).toEqual([devicePlanTool]);
      expect(request).not.toHaveProperty('responseFormat');
      expect(base.state.subgoals).toEqual([
        { ...subgoals[0], status: 'pending' },
      ]);
      expect(base.emitted).toEqual([
        expect.objectContaining({
          type: 'ai.plan.proposed',
          message: '- [pending] open: Open settings (evidence: Settings shown)',
          data: {
            reason: 'initial complexity policy',
            subgoalCount: 1,
            clientMessageId: 'msg-1',
          },
        }),
      ]);
    });

    it('falls back to the prompt as a single subgoal and reports later updates', async () => {
      const base = setup([
        toolResponse('submit_device_plan', { subgoals }),
        textResponse('not a plan'),
      ]);

      await base.service.updatePlan(turn(base));
      await base.service.updatePlan({ ...turn(base), reason: 'stuck' });

      expect(base.state.subgoals).toEqual([
        expect.objectContaining({ id: 'goal-1', goal: 'Open settings' }),
      ]);
      expect(base.emitted.at(-1)).toMatchObject({
        type: 'ai.plan.updated',
        data: { reason: 'stuck', subgoalCount: 1 },
      });
      expect(userText(base.chat.mock.calls[1])).toContain('stuck');
    });

    it('requests a JSON schema plan from structured-output models', async () => {
      const base = setup([textResponse(JSON.stringify({ subgoals }))]);
      const structured = {
        ...model,
        capabilities: { structuredOutput: true },
      } as AutomationAiProviderModel;

      await base.service.updatePlan(turn(base, { model: structured }));

      const request = base.chat.mock.calls[0][0];
      expect(request.tools).toEqual([]);
      expect(request.responseFormat).toEqual({
        type: 'json_schema',
        name: 'device_plan',
        schema: devicePlanSchema,
      });
      expect(base.state.subgoals.map(({ id }) => id)).toEqual(['open']);
    });

    it('omits planner tools for models that cannot call tools', async () => {
      const base = setup([textResponse(JSON.stringify({ subgoals }))]);
      const plain = {
        ...model,
        capabilities: { tools: false },
      } as AutomationAiProviderModel;

      await base.service.updatePlan(turn(base, { model: plain }));

      const request = base.chat.mock.calls[0][0];
      expect(request.tools).toEqual([]);
      expect(request).not.toHaveProperty('responseFormat');
      expect(base.state.subgoals.map(({ id }) => id)).toEqual(['open']);
    });
  });
});
