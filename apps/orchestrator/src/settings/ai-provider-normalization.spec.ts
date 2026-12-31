import { describe, it, expect } from 'vitest';
import {
  normalizeAiModel,
  normalizeAiProvider,
  normalizeDefaultModel,
} from './ai-provider-settings';
import { parseProviderRemoteModels } from './ai-provider-remote-models';

describe('AI provider normalization', () => {
  it('normalizes persisted provider and model input', () => {
    expect(
      normalizeAiProvider({
        id: 'openai',
        label: 'OpenAI',
        kind: 'openai',
        protocol: 'openai-chat-completions',
        serverFlavor: 'openai',
        baseUrl: 'https://api.openai.com///',
        models: [{ id: 'gpt-4o', label: '', default: true }],
      }),
    ).toMatchObject({
      id: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      models: [
        {
          id: 'gpt-4o',
          label: 'gpt-4o',
          roles: ['controller', 'planner'],
          defaultFor: ['controller', 'planner'],
        },
      ],
    });
  });

  it('keeps one enabled default model for each role', () => {
    const models = [
      normalizeAiModel({ id: 'a', label: 'a', default: true, enabled: false }),
      normalizeAiModel({
        id: 'b',
        label: 'b',
        roles: ['planner', 'vision'],
        defaultFor: ['planner', 'vision'],
        enabled: true,
      }),
      normalizeAiModel({
        id: 'c',
        label: 'c',
        roles: ['vision'],
        defaultFor: ['vision'],
        enabled: true,
      }),
    ];

    expect(
      normalizeDefaultModel(models).map((model) => model.defaultFor),
    ).toEqual([[], ['controller', 'planner', 'vision'], []]);
  });

  it('parses OpenAI-compatible remote model discovery', () => {
    expect(
      parseProviderRemoteModels({
        data: [
          {
            id: 'Gemma-4-E4B-it-GGUF',
            labels: ['tool-calling', 'vision', 'llamacpp'],
          },
        ],
      }),
    ).toEqual([
      {
        id: 'Gemma-4-E4B-it-GGUF',
        label: 'Gemma-4-E4B-it-GGUF',
        capabilities: { tools: true, vision: true },
      },
    ]);
  });
});
