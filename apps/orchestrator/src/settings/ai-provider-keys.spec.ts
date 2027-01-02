import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { openSecret, type SealedSecret } from '../database/secret-envelope';
import { setWorkflowKeyring } from '../database/workflow-keyring';
import { AiProviderSettingsService } from './ai-provider-settings.service';
import { MASKED_API_KEY } from './ai-provider-defaults';
import { OrchestratorSettingsStore } from './orchestrator-settings-store';

const KEYRING = 'a'.repeat(64);
const API_KEY = 'sk-private-marker';
const unavailable = {
  status: 503,
  response: { code: 'ai_key_unavailable' },
};

const model = {
  id: 'planner',
  label: 'Planner',
  roles: ['planner' as const],
  defaultFor: ['planner' as const],
  settings: {},
  enabled: true,
};
const provider = {
  id: 'primary',
  label: 'Primary',
  kind: 'openai-compatible' as const,
  baseUrl: 'https://example.test/v1',
  apiKey: API_KEY,
  enabled: true,
  models: [model],
};

describe('API keys of AI providers', () => {
  let directory: string;
  let settingsPath: string;

  /** A start of the orchestrator on the same settings file. */
  const start = async () => {
    const store = new OrchestratorSettingsStore(
      new ConfigService({
        app: {
          settingsPath,
          container: { image: 'rebroid:test' },
          redroid: {
            defaultInactivityTimeoutSeconds: 900,
            maxApkUploadSizeMb: 64,
          },
        },
      }),
    );
    const service = new AiProviderSettingsService(
      store,
      {} as never,
      {} as never,
    );
    await service.onApplicationBootstrap();
    return { store, service };
  };
  const file = () => readFile(settingsPath, 'utf8');
  const storedKey = async (index = 0) =>
    (
      JSON.parse(await file()) as {
        aiProviders: { apiKey: SealedSecret | string | null }[];
      }
    ).aiProviders[index].apiKey;
  /** The file of a release that stored plain keys. */
  const writeFormat1 = () =>
    writeFile(settingsPath, JSON.stringify({ aiProviders: [provider] }));

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-ai-keys-'));
    settingsPath = join(directory, 'settings.json');
    setWorkflowKeyring(KEYRING);
  });

  afterEach(async () => {
    setWorkflowKeyring(null);
    await rm(directory, { recursive: true, force: true });
  });

  it('stores a sealed key, answers with a mask and opens it for a request', async () => {
    const { service } = await start();

    const created = await service.createProvider(provider);
    expect(created.apiKey).toBe(MASKED_API_KEY);
    expect(JSON.stringify(await service.listProviders())).not.toMatch(
      /sk-private-marker|keyId/,
    );

    expect(await file()).not.toContain(API_KEY);
    expect(
      openSecret(
        ['ai-provider', 'primary', 'api-key'],
        (await storedKey(1)) as SealedSecret,
      ),
    ).toBe(API_KEY);
    const again = await start();
    await expect(
      again.service.getProviderForExecution('primary', undefined, 'planner'),
    ).resolves.toMatchObject({ provider: { apiKey: API_KEY } });
  });

  it('keeps the key through edits and a new id, and replaces or clears it on request', async () => {
    await writeFormat1();
    const { service } = await start();
    const sealed = await storedKey();
    const apiKey = async (id: string) =>
      (await service.getProviderForExecution(id, undefined, 'planner')).provider
        .apiKey;

    await service.updateProvider('primary', {
      label: 'Renamed',
      apiKey: MASKED_API_KEY,
    });
    expect(await storedKey()).toEqual(sealed);

    await service.updateProvider('primary', { id: 'second' });
    expect(await apiKey('second')).toBe(API_KEY);

    await service.updateProvider('second', { apiKey: ' next ' });
    expect(await apiKey('second')).toBe('next');

    await service.updateProvider('second', { apiKey: '' });
    expect(await storedKey()).toBeNull();
  });

  it('sends a kept key to no other server', async () => {
    const { service } = await start();
    await service.createProvider(provider);
    const move = (baseUrl: string, apiKey?: string | null) =>
      service.updateProvider('primary', { baseUrl, apiKey });
    const execution = () =>
      service.getProviderForExecution('primary', undefined, 'planner');

    await move('https://example.test/v2');
    for (const baseUrl of [
      'https://elsewhere.test/v1',
      'http://example.test/v1',
      'https://example.test:8443/v1',
    ])
      for (const apiKey of [undefined, MASKED_API_KEY])
        await expect(move(baseUrl, apiKey), baseUrl).rejects.toMatchObject({
          response: { code: 'ai_key_required' },
        });
    await expect(execution()).resolves.toMatchObject({
      provider: { baseUrl: 'https://example.test/v2', apiKey: API_KEY },
    });

    await move('https://elsewhere.test/v1', 'fresh');
    await expect(execution()).resolves.toMatchObject({
      provider: { baseUrl: 'https://elsewhere.test/v1', apiKey: 'fresh' },
    });
    await move('http://ollama.test', null);
    await move('http://another.test');
    await expect(execution()).resolves.toMatchObject({
      provider: { baseUrl: 'http://another.test', apiKey: null },
    });
  });

  it('seals the plain keys of an earlier release on the first start with a keyring', async () => {
    await writeFormat1();
    setWorkflowKeyring(null);
    const without = await start();
    await expect(
      without.service.getProviderForExecution('primary', undefined, 'planner'),
    ).rejects.toMatchObject(unavailable);
    await without.store.updateSettings((current) => ({
      ...current,
      maxApkUploadSizeMb: 80,
    }));
    expect(await storedKey()).toBe(API_KEY);

    setWorkflowKeyring(KEYRING);
    const { service } = await start();
    expect(await file()).not.toContain(API_KEY);
    expect(JSON.parse(await file())).toMatchObject({
      formatVersion: 3,
      maxApkUploadSizeMb: 80,
    });
    await expect(
      service.getProviderForExecution('primary', undefined, 'planner'),
    ).resolves.toMatchObject({ provider: { apiKey: API_KEY } });

    const sealed = await file();
    await start();
    expect(await file()).toBe(sealed);
  });

  it('asks for the key again when another keyring sealed it', async () => {
    const { service } = await start();
    await service.createProvider(provider);
    setWorkflowKeyring('b'.repeat(64));

    await expect(
      service.getProviderForExecution('primary', undefined, 'planner'),
    ).rejects.toMatchObject(unavailable);
    await service.updateProvider('primary', { apiKey: 'fresh' });
    await expect(
      service.getProviderForExecution('primary', undefined, 'planner'),
    ).resolves.toMatchObject({ provider: { apiKey: 'fresh' } });
  });
});
