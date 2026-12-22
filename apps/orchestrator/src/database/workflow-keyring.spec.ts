import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { orchestratorMigrations } from './migrations';
import {
  loadWorkflowKeyring,
  WorkflowKeyringUnavailable,
} from './workflow-keyring';

describe('workflow keyring provisioning', () => {
  let db: DataSource;
  let directory: string;
  let file: string;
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
    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE = file;
  });

  afterEach(async () => {
    process.env = { ...saved };
    await db.destroy();
    await rm(directory, { recursive: true, force: true });
  });

  it('does not create a new keyring while an SSH host has a sealed private key', async () => {
    await db.query(
      `INSERT INTO libvirt_hosts (id, kind, name, address, port, username, sealedPrivateKey)
       VALUES ('host-1', 'ssh', 'KVM', 'kvm.example.com', 22, 'root', '{"sealed":true}')`,
    );

    await expect(loadWorkflowKeyring(db.manager)).rejects.toBeInstanceOf(
      WorkflowKeyringUnavailable,
    );
    expect(existsSync(file)).toBe(false);
  });

  it('does not create a new keyring while the agent authority is sealed', async () => {
    await db.query(
      `INSERT INTO agent_authority (id, certificate, sealedPrivateKey) VALUES (1, 'pem', '{}')`,
    );

    await expect(loadWorkflowKeyring(db.manager)).rejects.toBeInstanceOf(
      WorkflowKeyringUnavailable,
    );
    expect(existsSync(file)).toBe(false);
  });

  it('creates the keyring when nothing is sealed', async () => {
    await db.query(
      `INSERT INTO libvirt_hosts (id, kind, name) VALUES ('far', 'agent', 'Far')`,
    );

    await loadWorkflowKeyring(db.manager);

    expect(existsSync(file)).toBe(true);
  });
});
