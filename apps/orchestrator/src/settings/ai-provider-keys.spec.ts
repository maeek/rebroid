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

  it('answers 503 without a keyring, stores no plain key and keeps the rest working', async () => {
    const first = await start();
    await first.service.createProvider(provider);
    const before = await file();
    setWorkflowKeyring(null);
    const { service, store } = await start();

    expect((await service.listProviders())[1]).toMatchObject({
      id: 'primary',
      apiKey: MASKED_API_KEY,
    });
    for (const attempt of [
      () => service.getProviderForExecution('primary', undefined, 'planner'),
      () => service.checkProviderHealth('primary'),
      () => service.listRemoteModels('primary'),
      () => service.createProvider({ ...provider, id: 'other' }),
      () => service.updateProvider('primary', { apiKey: 'plain' }),
      () => service.updateProvider('primary', { id: 'moved' }),
    ])
      await expect(attempt()).rejects.toMatchObject(unavailable);
    expect(await file()).toBe(before);

    await store.updateSettings((current) => ({
      ...current,
      maxApkUploadSizeMb: 80,
    }));
    setWorkflowKeyring(KEYRING);
    await expect(
      service.getProviderForExecution('primary', undefined, 'planner'),
    ).resolves.toMatchObject({ provider: { apiKey: API_KEY } });
  });

  it('uses a provider without a key when there is no keyring', async () => {
    setWorkflowKeyring(null);
    const { service } = await start();
    await service.createProvider({ ...provider, apiKey: null });
    await expect(
      service.getProviderForExecution('primary', undefined, 'planner'),
    ).resolves.toMatchObject({ provider: { apiKey: null } });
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
