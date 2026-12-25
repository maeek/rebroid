import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { orchestratorMigrations } from './migrations';
import {
  loadWorkflowKeyring,
  setWorkflowKeyring,
  workflowEncryptionKeys,
  WorkflowKeyringUnavailable,
} from './workflow-keyring';

describe('workflow keyring provisioning', () => {
  let db: DataSource;
  let directory: string;
  let file: string;
  let settingsFile: string;
  const saved = { ...process.env };

  beforeEach(async () => {
    db = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      migrations: orchestratorMigrations,
      migrationsRun: true,
    }).initialize();
    directory = await mkdtemp(join(tmpdir(), 'keyring-'));
    file = join(directory, 'input-keys');
    settingsFile = join(directory, 'settings.json');
    setWorkflowKeyring(null);
    process.env.SETTINGS_PATH = settingsFile;
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE = file;
  });

  afterEach(async () => {
    process.env = { ...saved };
    setWorkflowKeyring(null);
    await db.destroy();
    await rm(directory, { recursive: true, force: true });
  });

  const sealed = '{"data":"x"}';
  const insertAutomation = `INSERT INTO automations (id, ownerUserId, name, definitionJson, inputSecretsJson)
    VALUES ('workflow', 'owner', 'Workflow', '{}', `;
  const insertWebhook = `INSERT INTO workflow_webhooks (id, ownerUserId, name, digest, sealedCapability)
    VALUES ('webhook', 'owner', 'Release', 'digest', `;

  it.each<[string, string[]]>([
    ['a webhook has a sealed URL', [`${insertWebhook}'${sealed}')`]],
    ['a workflow has secret inputs', [`${insertAutomation}'${sealed}')`]],
    [
      'a trigger has secret inputs',
      [
        `${insertAutomation}'{}')`,
        `INSERT INTO automation_triggers
           (id, ownerUserId, name, automationId, targetDeviceId, triggerType, triggerConfigJson, inputSecretsJson)
         VALUES ('trigger', 'owner', 'Nightly', 'workflow', 'phone', 'schedule', '{}', '${sealed}')`,
      ],
    ],
    [
      'a webhook listener has secret inputs',
      [
        `${insertAutomation}'{}')`,
        `${insertWebhook}NULL)`,
        `INSERT INTO workflow_webhook_listeners
           (id, endpointId, workflowId, targetDeviceId, definitionHash, configJson, inputSecretsJson)
         VALUES ('listener', 'webhook', 'workflow', 'phone', 'hash', '{}', '${sealed}')`,
      ],
    ],
    [
      'an SSH host has a sealed private key',
      [
        `INSERT INTO libvirt_hosts (id, kind, name, address, port, username, sealedPrivateKey)
         VALUES ('host-1', 'ssh', 'KVM', 'kvm.example.com', 22, 'root', '${sealed}')`,
      ],
    ],
    [
      'the agent authority is sealed',
      [
        `INSERT INTO agent_authority (id, certificate, sealedPrivateKey) VALUES (1, 'pem', '${sealed}')`,
      ],
    ],
    [
      'a workspace template has a sealed environment',
      [
        `INSERT INTO container_workspace_templates
           (id, name, imageId, home, containersPerUser, audience, settings, sealedEnvironment)
         VALUES ('template', 'Browser', 'browser', 'kept', 1, 'everyone', '{}', '${sealed}')`,
      ],
    ],
    [
      'a table added later has a sealed value',
      [
        `CREATE TABLE "later ""quoted"" table" (id TEXT, sealedToken TEXT)`,
        `INSERT INTO "later ""quoted"" table" VALUES ('empty', NULL), ('full', '${sealed}')`,
      ],
    ],
  ])('does not create a new keyring while %s', async (_case, statements) => {
    for (const statement of statements) await db.query(statement);

    await expect(loadWorkflowKeyring(db.manager)).rejects.toBeInstanceOf(
      WorkflowKeyringUnavailable,
    );
    expect(existsSync(file)).toBe(false);
  });

  it('does not create a new keyring for a database without columns for sealed values', async () => {
    const other = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
    }).initialize();
    try {
      await other.query('CREATE TABLE notes (id TEXT, body TEXT)');

      await expect(loadWorkflowKeyring(other.manager)).rejects.toBeInstanceOf(
        WorkflowKeyringUnavailable,
      );
      expect(existsSync(file)).toBe(false);
    } finally {
      await other.destroy();
    }
  });

  it.each([
    ['holds a sealed AI key', '{"aiProviders":[{"apiKey":{"data":"x"}}]}'],
    ['is damaged', '{'],
  ])(
    'does not create a new keyring while the settings file %s',
    async (_case, content) => {
      await writeFile(settingsFile, content);

      await expect(loadWorkflowKeyring(db.manager)).rejects.toBeInstanceOf(
        WorkflowKeyringUnavailable,
      );
      expect(existsSync(file)).toBe(false);
      expect(workflowEncryptionKeys()).toBeNull();
    },
  );

  it('creates the keyring for an empty database', async () => {
    await loadWorkflowKeyring(db.manager);

    expect(existsSync(file)).toBe(true);
    expect(workflowEncryptionKeys()).toHaveLength(1);
  });

  it('creates the keyring when nothing is sealed', async () => {
    await writeFile(settingsFile, '{"aiProviders":[{"apiKey":"plain"}]}');
    await db.query(
      `INSERT INTO libvirt_hosts (id, kind, name) VALUES ('far', 'agent', 'Far')`,
    );
    await db.query(`${insertAutomation}'{}')`);
    await db.query(`${insertWebhook}NULL)`);
    await db.query(
      `INSERT INTO container_workspace_templates
         (id, name, imageId, home, containersPerUser, audience, settings)
       VALUES ('template', 'Browser', 'browser', 'kept', 1, 'everyone', '{}')`,
    );

    await loadWorkflowKeyring(db.manager);

    expect(existsSync(file)).toBe(true);
    expect(workflowEncryptionKeys()).toHaveLength(1);
  });
});
