import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { setImmediate } from 'node:timers/promises';
import { ConfigService } from '@nestjs/config';
import { maximumProviderJsonBytes } from '../ai-provider/ai-provider-http';
import { providerStreamLimits } from '../ai-provider/ai-provider-stream';
import { AiProviderModelDownloadService } from './ai-provider-model-download.service';
import { setWorkflowKeyring } from '../database/workflow-keyring';
import { normalizeAiProvider } from './ai-provider-normalization';
import {
  OrchestratorSettingsStore,
  type StoredOrchestratorSettings,
} from './orchestrator-settings-store';

const setup = (response: Response, apiKey: string | null = null) => {
  global.fetch = vi.fn().mockResolvedValue(response);
  const store = {
    getStoredSettings: vi.fn(async () => ({
      aiProviders: [
        { id: 'local', kind: 'ollama', baseUrl: 'http://ollama.test', apiKey },
      ],
    })),
    updateSettings: vi.fn().mockResolvedValue(undefined),
  };
  const service = new AiProviderModelDownloadService(
    store as unknown as OrchestratorSettingsStore,
  );
  return { service, store };
};

describe('AiProviderModelDownloadService', () => {
  const originalFetch = global.fetch;
  beforeEach(() => {
    setWorkflowKeyring('a'.repeat(64));
  });
  afterEach(() => {
    setWorkflowKeyring(null);
    global.fetch = originalFetch;
  });

  it('preserves progress updates and consumes an unterminated final event', async () => {
    let writer!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        writer = controller;
      },
    });
    const { service, store } = setup(new Response(body));
    const job = await service.download('local', 'model:tag');
    const encoder = new TextEncoder();
    writer.enqueue(encoder.encode('{"status":"pulling",'));
    writer.enqueue(encoder.encode('"total":20,"completed":5}\r'));
    writer.enqueue(encoder.encode('\n'));
    await setImmediate();

    expect(service.get('local', job.id)).toMatchObject({
      status: 'running',
      message: 'pulling',
      percent: 25,
    });

    expect(service.listActive('local')).toEqual([
      expect.objectContaining({ id: job.id, percent: 25 }),
    ]);
    expect(service.listActive('other')).toEqual([]);
    writer.enqueue(encoder.encode('{"status":"success"}'));
    writer.close();
    await setImmediate();

    expect(service.get('local', job.id)).toMatchObject({
      status: 'completed',
      percent: 100,
    });
    expect(service.listActive('local')).toEqual([]);
    expect(store.updateSettings).toHaveBeenCalledTimes(1);
  });

  it('authenticates downloads and removes echoed credentials from polling responses', async () => {
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const { service } = setup(
      new Response(
        new ReadableStream({
          start(controller) {
            stream = controller;
          },
        }),
      ),
      'fixture-key',
    );
    const job = await service.download('local', 'test-model');
    expect(global.fetch).toHaveBeenCalledWith(
      'http://ollama.test/api/pull',
      expect.objectContaining({
        headers: {
          authorization: 'Bearer fixture-key',
          'content-type': 'application/json',
        },
      }),
    );
    const encoder = new TextEncoder();
    stream.enqueue(encoder.encode('{"status":"hello fixture-key"}\n'));
    await setImmediate();
    expect(service.listActive('local')[0].message).toBe('hello [redacted]');
    stream.enqueue(encoder.encode('{"error":"rejected fixture-key"}\n'));
    stream.close();
    await setImmediate();
    expect(service.get('local', job.id)).toMatchObject({
      status: 'failed',
      message: 'Ollama model download failed: rejected [redacted]',
    });
  });

  it('preserves the existing default model roles on a repeated download', async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValue(new Response('{"status":"success"}\n'));
    const store = new OrchestratorSettingsStore(
      new ConfigService({
        app: {
          container: { image: 'rebroid:test' },
          redroid: {
            defaultInactivityTimeoutSeconds: 900,
            maxApkUploadSizeMb: 64,
          },
        },
      }),
    );
    let settings: StoredOrchestratorSettings = {
      ...store.defaults(),
      aiProviders: [
        normalizeAiProvider({
          id: 'local',
          label: 'Local',
          kind: 'ollama',
          baseUrl: 'http://ollama.test',
          models: [
            {
              id: 'first',
              label: 'First',
              enabled: true,
              roles: ['controller', 'planner', 'vision'],
              defaultFor: [],
              settings: {},
            },
            {
              id: 'preferred',
              label: 'Preferred',
              enabled: true,
              roles: ['controller', 'planner', 'vision'],
              defaultFor: ['controller', 'planner', 'vision'],
              settings: {},
            },
          ],
        }),
      ],
    };
    vi.spyOn(store, 'getStoredSettings').mockImplementation(
      async () => settings,
    );
    vi.spyOn(store, 'updateSettings').mockImplementation(async (update) => {
      settings = await update(settings);
      return settings;
    });
    const service = new AiProviderModelDownloadService(store);

    const job = await service.download('local', 'preferred');
    await setImmediate();
    expect(service.get('local', job.id).status).toBe('completed');
    expect(
      settings.aiProviders[0].models.map(({ id, defaultFor }) => [
        id,
        defaultFor,
      ]),
    ).toEqual([
      ['first', []],
      ['preferred', ['controller', 'planner', 'vision']],
    ]);
  });

  it.each([
    {
      status: 200,
      size: providerStreamLimits.frameCharacters,
      message: 'stream frame size',
    },
    { status: 500, size: maximumProviderJsonBytes, message: 'JSON body size' },
  ])(
    'cancels an oversized HTTP $status body and leaves the model unregistered',
    async ({ status, size, message }) => {
      const cancel = vi.fn();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(size + 1).fill(120));
        },
        cancel,
      });
      const { service, store } = setup(new Response(body, { status }));
      const job = await service.download('local', 'model:tag');
      await setImmediate();

      expect(service.get('local', job.id)).toMatchObject({
        status: 'failed',
        message: expect.stringContaining(message),
      });
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(body.locked).toBe(false);
      expect(store.updateSettings).not.toHaveBeenCalled();
    },
  );

  it('preserves the provider error message for a valid HTTP error response', async () => {
    const { service } = setup(
      Response.json({ error: 'model unavailable' }, { status: 404 }),
    );
    const job = await service.download('local', 'model:tag');
    await setImmediate();

    expect(service.get('local', job.id)).toMatchObject({
      status: 'failed',
      message: 'Ollama model download failed: model unavailable',
    });
  });

  it.each([
    ['{"status":"pulling"}\n', 'without confirming success'],
    [
      '{"status":"success"}\n{"status":"pulling"}\n',
      'without confirming success',
    ],
    ['{"status":"pulling"}\n{"error":"connection lost"}\n', 'connection lost'],
  ])(
    'leaves the catalog unchanged for an unsuccessful download',
    async (body, message) => {
      const { service, store } = setup(new Response(body));
      const job = await service.download('local', 'model:tag');
      await setImmediate();
      expect(service.get('local', job.id)).toMatchObject({
        status: 'failed',
        message: expect.stringContaining(message),
      });
      expect(store.updateSettings).not.toHaveBeenCalled();
    },
  );

  it('rejects publication when the provider endpoint changes after admission', async () => {
    let writer!: ReadableStreamDefaultController<Uint8Array>;
    const { service, store } = setup(
      new Response(
        new ReadableStream({
          start(controller) {
            writer = controller;
          },
        }),
      ),
    );
    const changed = {
      aiProviders: [
        normalizeAiProvider({
          id: 'local',
          label: 'Local',
          kind: 'ollama',
          baseUrl: 'http://another.test',
          models: [],
        }),
      ],
    };
    store.updateSettings.mockImplementation(async (update) => update(changed));

    const job = await service.download('local', 'model:tag');
    expect(global.fetch).toHaveBeenCalledWith(
      'http://ollama.test/api/pull',
      expect.anything(),
    );
    writer.enqueue(new TextEncoder().encode('{"status":"success"}\n'));
    writer.close();
    await setImmediate();

    expect(service.get('local', job.id)).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('provider connection changed'),
    });
    expect(changed.aiProviders[0].models).toEqual([]);
  });

  it('evicts the oldest completed downloads from polling history', async () => {
    const { service } = setup(new Response());
    vi.mocked(global.fetch).mockImplementation(
      async () => new Response('{"status":"success"}\n'),
    );
    const ids: string[] = [];
    for (let index = 0; index < 129; index++) {
      ids.push((await service.download('local', `model:${index}`)).id);
      await setImmediate();
    }
    expect(() => service.get('local', ids[0])).toThrow('was not found');
    expect(service.get('local', ids[1]).status).toBe('completed');
    expect(service.listActive('local')).toEqual([]);
  });
});
