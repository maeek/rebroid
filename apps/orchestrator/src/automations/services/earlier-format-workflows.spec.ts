import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { orchestratorMigrations } from '../../database/migrations';
import { SerialQueue } from '../../common/serial-queue';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { AutomationConditionService } from '../condition/automation-condition.service';
import { AutomationDefinitionNormalizerService } from '../definition/automation-definition-normalizer.service';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { Automation } from '../entities/automation.entity';
import { AutomationRun } from '../entities/automation-run.entity';
import { AutomationTrigger } from '../entities/automation-trigger.entity';
import { hashWebhookValue } from '../webhooks/workflow-webhook';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationsRepository } from '../persistence/automations.repository';
import { WorkflowWebhooksRepository } from '../persistence/workflow-webhooks.repository';
import { commandRegistry } from '../testing/command-registry';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { AutomationsQueryService } from './automations-query.service';
import { AutomationsService } from './automations.service';
import { setWorkflowKeyring } from '../../database/workflow-keyring';

const machine = { key: 'machine', type: 'android', required: true };
const releases = join(__dirname, '../../../test/fixtures/releases');

const openWorld = async (database: string, migrate = true) => {
  const db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database,
    entities: [Automation, AutomationRun, AutomationTrigger],
    ...(migrate && { migrations: orchestratorMigrations, migrationsRun: true }),
  }).initialize();
  const registry = commandRegistry();
  const definitions = new AutomationDefinitionService(
    new AutomationDefinitionNormalizerService(
      registry,
      new AutomationConditionService(),
    ),
  );
  const workflows = new AutomationsRepository(db.getRepository(Automation));
  const mapper = new AutomationsDtoMapper(definitions);
  const queries = new AutomationsQueryService(
    workflows,
    new AutomationRunsRepository(
      db.getRepository(AutomationRun),
      new SerialQueue(),
    ),
    mapper,
  );
  const service = new AutomationsService(
    workflows,
    definitions,
    mapper,
    queries,
    {} as never,
  );
  const webhooks = new WorkflowWebhooksRepository(db, new SerialQueue());
  const savedText = async (id: string) =>
    (await db.getRepository(Automation).findOneByOrFail({ id })).definitionJson;
  return { db, definitions, queries, service, webhooks, savedText };
};
type World = Awaited<ReturnType<typeof openWorld>>;

describe('workflows of a release database', () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-formats-'));
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it('list and open as Android, keep their text and leave webhook listeners unmarked', async () => {
    const versions = (await readdir(releases, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => name);
    expect(versions).toEqual(
      expect.arrayContaining(['v0.7.0', 'v0.8.0', 'v1.0.0']),
    );

    for (const version of versions) {
      const database = join(directory, `${version}.sqlite`);
      await copyFile(join(releases, version, 'orchestrator.sqlite'), database);
      const id = 'workflow-open-settings';

      // The fixture has placeholders where a release stores the listener.
      const released = await openWorld(database, false);
      const [{ definitionJson: text }] = await released.db.query<
        Array<{ definitionJson: string }>
      >('SELECT definitionJson FROM automations WHERE id = ?', [id]);
      await released.db.query(
        'UPDATE workflow_webhook_listeners SET definitionHash = ?, configJson = ?',
        [
          hashWebhookValue(text),
          JSON.stringify({
            workflowId: id,
            targetDeviceId: 'device',
            startPolicy: 'require-running',
            mappings: {},
          }),
        ],
      );
      await released.db.destroy();

      const { db, queries, webhooks, savedText } = await openWorld(database);
      try {
        const options = await queries.listRunnableOptions('fixture-owner');
        const option = options.find((each) => each.id === id);
        expect(option).toMatchObject({ id, name: 'Open settings' });
        expect(option).not.toHaveProperty('inputs');
        const { definition } = await queries.get('fixture-owner', id);
        expect(definition).toMatchObject({
          apiVersion: 'rebroid.io/automation/v3',
          kind: 'Workflow',
          spec: { inputs: [machine] },
        });
        expect(definition.spec.steps).toEqual([
          expect.objectContaining({ id: 'launch' }),
          {
            id: 'check',
            uses: 'android.assertTextExists',
            with: { text: 'Settings' },
          },
        ]);
        const endpoints = await webhooks.list('fixture-owner');
        const endpoint = endpoints.find((each) => each.id === 'webhook-deploy');
        expect(endpoint?.listeners).toMatchObject([{ needsReview: false }]);
        expect(await savedText(id)).toBe(text);
      } finally {
        await db.destroy();
      }
    }
  });
});

/** Format v2 as v0.8.0 saves the workflow of the editor's preview, with an input and a branch. */
const saved = JSON.stringify({
  apiVersion: 'rebroid.io/automation/v2',
  kind: 'AndroidAutomation',
  metadata: { name: 'Daily inventory check' },
  spec: {
    inputs: [
      { key: 'machine', type: 'text', default: 'till' },
      { key: 'token', type: 'secret' },
    ],
    steps: [
      { id: 'wake', uses: 'android.viewerCommand', with: { command: 'wake' } },
      {
        id: 'wait',
        uses: 'android.wait',
        with: { durationMs: 1000 },
        onFailure: {
          steps: [{ id: 'keep', uses: 'artifact.saveScreenshot', with: {} }],
        },
      },
      {
        id: 'signed_in',
        uses: 'assert.textExists',
        with: { text: { $input: 'token' }, match: 'exact', source: 'label' },
      },
      {
        id: 'log',
        uses: 'debug.log',
        with: { message: { $input: 'machine' } },
      },
    ],
  },
});

describe('saving a workflow that is stored in format v2', () => {
  let world: World;
  const id = 'workflow';
  const update = (fields: object) =>
    world.service.update('owner', id, { ...fields } as never);
  /** Saves the workflow as an old release did, with a listener that approves its text. */
  const insertWithListener = async () => {
    await insert(saved);
    const { endpoint } = await world.webhooks.create('owner', 'Till');
    await world.webhooks.addListener('owner', endpoint.id, {
      listenerId: 'listener',
      config: {
        workflowId: id,
        targetDeviceId: 'device',
        startPolicy: 'require-running',
        mappings: {},
      },
      target: { kind: 'device', id: 'device' },
      definitionHash: hashWebhookValue(saved),
      inputSecretsJson: '{}',
      workflowRevision: 0,
    });
  };
  const listenerNeedsReview = async () =>
    (await world.webhooks.list('owner'))[0].listeners[0].needsReview;
  const insert = (definitionJson: string) =>
    world.db.getRepository(Automation).insert({
      id,
      ownerUserId: 'owner',
      name: 'Daily inventory check',
      definitionJson,
    });

  beforeEach(async () => {
    setWorkflowKeyring('03'.repeat(32));
    world = await openWorld(':memory:');
  });
  afterEach(async () => {
    await world.db.destroy();
    setWorkflowKeyring(null);
  });

  it('keeps the text and its webhook listeners when nothing or only a secret changed, however the client writes it', async () => {
    await insertWithListener();
    const { yaml, definition } = await world.queries.get('owner', id);
    await update({ yaml });
    await update({ definition });
    await update({ definition: JSON.parse(saved) as object });
    expect(await world.savedText(id)).toBe(saved);
    const { inputRevision } = await world.queries.get('owner', id);
    await update({ yaml, inputRevision, secretChanges: { token: 'secret' } });
    expect(await world.savedText(id)).toBe(saved);
    expect(await listenerNeedsReview()).toBe(false);
    await expect(world.queries.get('owner', id)).resolves.toMatchObject({
      configuredSecrets: ['token'],
    });
  });

  it('writes format v3 and marks its listeners when something changed', async () => {
    await insertWithListener();
    const { yaml } = await world.queries.get('owner', id);
    await update({
      yaml: yaml.replace('durationMs: 1000', 'durationMs: 2000'),
    });
    expect(await listenerNeedsReview()).toBe(true);
    const text = JSON.parse(await world.savedText(id)) as {
      apiVersion: string;
      spec: { inputs: unknown[]; steps: Array<{ uses: string }> };
    };
    expect(text.apiVersion).toBe('rebroid.io/automation/v3');
    expect(text.spec.inputs).toEqual([
      { ...machine, key: 'machine_2' },
      { key: 'machine', type: 'text', default: 'till' },
      { key: 'token', type: 'secret' },
    ]);
    expect(text.spec.steps.map(({ uses }) => uses)).toEqual([
      'android.viewerCommand',
      'flow.wait',
      'android.assertTextExists',
      'debug.log',
    ]);
  });

  it('repairs a workflow that can no longer be read', async () => {
    await insert('{"kind":"Broken"}');
    const definition = JSON.parse(saved) as object;
    await expect(update({ definition })).resolves.toMatchObject({
      name: 'Daily inventory check',
    });
  });

  it('refuses a secret for the machine', async () => {
    const definition = JSON.parse(saved) as object;
    await expect(
      world.service.create({
        ownerUserId: 'owner',
        definition: definition as never,
        secretChanges: { machine_2: 'device-1' },
      }),
    ).rejects.toThrow('"machine_2" is the machine of the run.');
  });
});

describe('a client that sends format v2', () => {
  it('imports every renamed step, with references to the ids it left out', async () => {
    const { db, definitions } = await openWorld(':memory:');
    await db.destroy();
    const definition = definitions.parseYaml(`
apiVersion: rebroid.io/automation/v2
kind: AndroidAutomation
metadata: { name: Everything }
spec:
  steps:
    - { uses: android.wait, with: { durationMs: 10 } }
    - { uses: android.tapNormalized, with: { x: 0.5, y: 0.5 } }
    - uses: android.swipeNormalized
      with: { start: { x: 0.5, y: 0.8 }, end: { x: 0.5, y: 0.2 }, durationMs: 300 }
    - { uses: android.inputText, with: { text: hello } }
    - { uses: android.screenshot }
    - { uses: artifact.saveScreenshot }
    - { uses: android.getClipboard }
    - uses: android.setClipboard
      with: { text: { $ref: { source: stepOutput, stepId: android-getClipboard-7, outputKey: text } } }
    - { uses: container.network.allowCidr, with: { cidr: 10.0.0.0/8 } }
    - { uses: container.network.removeAllowedCidr, with: { cidr: 10.0.0.0/8 } }
    - { uses: container.network.clearAllowedCidrs }
    - { uses: container.network.setRestrictions, with: { enabled: true } }
    - { uses: container.network.resetPolicy }
    - { uses: container.network.setEgressGateway, with: { gateway: null } }
    - { uses: assert.textExists, with: { text: Settings } }
    - { uses: assert.textMissing, with: { text: Error } }
    - { type: ref, target: android-wait-1, maxJumps: 2 }
`);
    expect(
      definition.spec.steps.map((step) => ('uses' in step ? step.uses : '')),
    ).toEqual([
      'flow.wait',
      'screen.tap',
      'screen.swipe',
      'screen.typeText',
      'screen.capture',
      'screen.capture',
      'clipboard.read',
      'clipboard.write',
      'android.network.allowCidr',
      'android.network.removeAllowedCidr',
      'android.network.clearAllowedCidrs',
      'android.network.setRestrictions',
      'android.network.resetPolicy',
      'android.network.setEgressGateway',
      'android.assertTextExists',
      'android.assertTextMissing',
      '',
    ]);
    expect(definition.spec.inputs).toEqual([machine]);
    // What it answers with is accepted again.
    expect(definitions.parseYaml(definitions.toYaml(definition))).toEqual(
      definition,
    );
  });
});
