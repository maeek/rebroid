// Runs under Next, Vitest and plain Node (the restore CLI), so it imports only relative `.ts` files.
import { freshWebSchema, webSchemaVersion } from '../schema.ts'
import { moveAssistantTokens } from './assistants-from-tokens.ts'
import { runWebMigrations, type WebDatabaseDriver, type WebMigration } from './runner.ts'

/**
 * Steps from older released schemas, oldest first. Schema version 9 ships in v0.7.0, the oldest release
 * with a committed fixture. To change the schema, bump `webSchemaVersion`, update `freshWebSchema`, and add a step
 * here that brings a database at the previous version to the same shape.
 */
const webMigrations: readonly WebMigration[] = [
  {
    // Account policy and per-account activity. Existing accounts count as active from the upgrade, so turning on
    // inactive-account disabling never disables an account that the upgrade could not see being used.
    // Existing accounts start in English, marked as the instance default so the browser suggestion can still apply.
    version: 10,
    up: db => {
      db.exec(`
        CREATE TABLE account_policy (
          id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
          policy_json TEXT NOT NULL CHECK (json_valid(policy_json)),
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE account_activity (
          user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          last_active_at INTEGER NOT NULL
        );
        ALTER TABLE users ADD COLUMN locale TEXT NOT NULL DEFAULT 'en';
        ALTER TABLE users ADD COLUMN locale_source TEXT NOT NULL DEFAULT 'default'
          CHECK (locale_source IN ('default', 'user'));
      `)
      db.prepare('INSERT INTO account_activity (user_id, last_active_at) SELECT id, ? FROM users').run(Date.now())
    }
  },
  {
    // Audit events say who acted: an account (or the system, with no account), a scheduled task, or a change made
    // outside Rebroid. Every existing event keeps the first meaning.
    version: 11,
    up: db => {
      db.exec(`
        ALTER TABLE audit_events ADD COLUMN actor_kind TEXT NOT NULL DEFAULT 'user'
          CHECK (actor_kind IN ('user', 'scheduled_task', 'outside'));
      `)
    }
  },
  {
    // A shortcut can also run on a virtual machine or a container. SQLite cannot change a CHECK, so the table is made
    // again; it fills `target_kind` itself.
    version: 12,
    up: db => {
      db.exec(`
        ALTER TABLE workflow_shortcuts RENAME TO workflow_shortcuts_11;
        CREATE TABLE workflow_shortcuts (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          schema_version INTEGER NOT NULL DEFAULT 1 CHECK (schema_version = 1),
          revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
          settings TEXT NOT NULL CHECK (json_valid(settings)),
          target_kind TEXT GENERATED ALWAYS AS (json_extract(settings, '$.target.kind')) STORED NOT NULL
            CHECK (target_kind IN ('managed', 'external', 'virtual-machine', 'container')),
          target_name TEXT NOT NULL,
          workflow_name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO workflow_shortcuts
          (id, user_id, schema_version, revision, settings, target_name, workflow_name, created_at, updated_at)
          SELECT id, user_id, schema_version, revision, settings, target_name, workflow_name, created_at, updated_at
          FROM workflow_shortcuts_11;
        DROP TABLE workflow_shortcuts_11;
        CREATE INDEX workflow_shortcuts_owner ON workflow_shortcuts(user_id, created_at, id);
        CREATE INDEX workflow_shortcuts_owner_kind ON workflow_shortcuts(user_id, target_kind, created_at, id);
      `)
    }
  },
  {
    // A shortcut can also open a container workspace or a remote desktop, so the table is made again as in version 12.
    version: 13,
    up: db => {
      db.exec(`
        ALTER TABLE workflow_shortcuts RENAME TO workflow_shortcuts_12;
        CREATE TABLE workflow_shortcuts (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          schema_version INTEGER NOT NULL DEFAULT 1 CHECK (schema_version = 1),
          revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
          settings TEXT NOT NULL CHECK (json_valid(settings)),
          target_kind TEXT GENERATED ALWAYS AS (json_extract(settings, '$.target.kind')) STORED NOT NULL
            CHECK (target_kind IN (
              'managed', 'external', 'virtual-machine', 'container', 'container-workspace', 'remote-desktop'
            )),
          target_name TEXT NOT NULL,
          workflow_name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO workflow_shortcuts
          (id, user_id, schema_version, revision, settings, target_name, workflow_name, created_at, updated_at)
          SELECT id, user_id, schema_version, revision, settings, target_name, workflow_name, created_at, updated_at
          FROM workflow_shortcuts_12;
        DROP TABLE workflow_shortcuts_12;
        CREATE INDEX workflow_shortcuts_owner ON workflow_shortcuts(user_id, created_at, id);
        CREATE INDEX workflow_shortcuts_owner_kind ON workflow_shortcuts(user_id, target_kind, created_at, id);
      `)
    }
  },
  {
    // What an administrator decides about API tokens and AI assistants. Without a row the defaults apply.
    version: 14,
    up: db => {
      db.exec(`
        CREATE TABLE access_rules (
          id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
          rules_json TEXT NOT NULL CHECK (json_valid(rules_json)),
          updated_at INTEGER NOT NULL
        );
      `)
    }
  },
  {
    // A session is opened by a token of its own instead of a signed cookie. Nobody has a token for the sessions so
    // far, so everyone signs in again. Without signed cookies there is no epoch that could refuse them.
    version: 15,
    up: db => {
      db.exec(`
        DROP TABLE auth_state;
        DROP TABLE account_sessions;
        CREATE TABLE account_sessions (
          id TEXT PRIMARY KEY NOT NULL,
          token_digest TEXT NOT NULL UNIQUE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          session_version INTEGER NOT NULL,
          browser TEXT NOT NULL,
          operating_system TEXT NOT NULL,
          signed_in_at INTEGER NOT NULL,
          last_active_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE INDEX account_sessions_user_activity ON account_sessions(user_id, last_active_at DESC);
        CREATE INDEX account_sessions_expiry ON account_sessions(expires_at);
      `)
    }
  },
  {
    // What a person allows their own AI assistants at most. Without a row the rules of the administrator hold alone.
    version: 16,
    up: db => {
      db.exec(`
        CREATE TABLE own_assistant_limits (
          user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          limits_json TEXT NOT NULL CHECK (json_valid(limits_json)),
          updated_at INTEGER NOT NULL
        );
      `)
    }
  },
  {
    // A shortcut can also start a workflow that runs without a machine, so the table is made again as in version 12. It
    // remembers whether an AI assistant changed it last, because its runs then keep to the rules for assistants.
    version: 17,
    up: db => {
      db.exec(`
        ALTER TABLE workflow_shortcuts RENAME TO workflow_shortcuts_16;
        CREATE TABLE workflow_shortcuts (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          schema_version INTEGER NOT NULL DEFAULT 1 CHECK (schema_version = 1),
          revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
          settings TEXT NOT NULL CHECK (json_valid(settings)),
          target_kind TEXT GENERATED ALWAYS AS (json_extract(settings, '$.target.kind')) STORED NOT NULL
            CHECK (target_kind IN (
              'managed', 'external', 'virtual-machine', 'container', 'container-workspace', 'remote-desktop', 'none'
            )),
          target_name TEXT NOT NULL,
          workflow_name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          changed_by_assistant INTEGER NOT NULL DEFAULT 0 CHECK (changed_by_assistant IN (0, 1))
        );
        INSERT INTO workflow_shortcuts
          (id, user_id, schema_version, revision, settings, target_name, workflow_name, created_at, updated_at)
          SELECT id, user_id, schema_version, revision, settings, target_name, workflow_name, created_at, updated_at
          FROM workflow_shortcuts_16;
        DROP TABLE workflow_shortcuts_16;
        CREATE INDEX workflow_shortcuts_owner ON workflow_shortcuts(user_id, created_at, id);
        CREATE INDEX workflow_shortcuts_owner_kind ON workflow_shortcuts(user_id, target_kind, created_at, id);
      `)
    }
  },
  {
    // An AI assistant is no API token any more: it has a token that works only at the MCP server, and what it may do is
    // set for it alone. A shortcut remembers which assistants changed it last. Nobody knows which ones it was so far.
    version: 18,
    up: db => {
      db.exec(`
        CREATE TABLE assistants (
          id TEXT PRIMARY KEY NOT NULL,
          owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          tool TEXT NOT NULL,
          access_json TEXT CHECK (access_json IS NULL OR json_valid(access_json)),
          digest TEXT UNIQUE,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          last_used_at INTEGER
        );
        CREATE INDEX assistants_owner ON assistants(owner_id, created_at);
        ALTER TABLE workflow_shortcuts ADD COLUMN changed_by_assistants TEXT;
        UPDATE workflow_shortcuts SET changed_by_assistants = 'unknown' WHERE changed_by_assistant = 1;
        ALTER TABLE workflow_shortcuts DROP COLUMN changed_by_assistant;
      `)
      moveAssistantTokens(db)
      db.exec('DROP TABLE own_assistant_limits;')
    }
  }
]

/** Creates, upgrades or refuses a web database so that it matches `webSchemaVersion`. */
export const migrateWebDatabase = (db: WebDatabaseDriver) =>
  runWebMigrations(db, { version: webSchemaVersion, freshSchema: freshWebSchema, migrations: webMigrations })
