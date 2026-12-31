import fs from 'node:fs';
import { open } from 'node:fs/promises';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import sqlite from 'node:sqlite';

/**
 * Leaves out the flush to the disk after a write. Only a power cut can tell the difference, no test cuts it, and the
 * wait is a fifth of the time of the tests with a database.
 */
const once = Symbol.for('rebroid.test.no-disk-flush');
const worker = globalThis as { [once]?: true };

if (!worker[once]) {
  worker[once] = true;

  // On the first use of a connection: the constructor itself cannot be replaced for modules that import it.
  const requireOfOrchestrator = createRequire(path.resolve(import.meta.dirname, '../apps/orchestrator/package.json'));
  const connection = requireOfOrchestrator('better-sqlite3').prototype;
  const { pragma } = connection;
  const known = new WeakSet();
  for (const name of ['exec', 'pragma', 'prepare']) {
    const method = connection[name];
    connection[name] = function (this: { readonly: boolean }, ...args: unknown[]) {
      if (!known.has(this) && !this.readonly) pragma.call(this, 'synchronous = OFF');
      known.add(this);
      return method.apply(this, args);
    };
  }

  const { DatabaseSync } = sqlite;
  sqlite.DatabaseSync = class extends DatabaseSync {
    constructor(...args: ConstructorParameters<typeof DatabaseSync>) {
      super(...args);
      if (this.isOpen && !args[1]?.readOnly) this.exec('PRAGMA synchronous = OFF');
    }
  };

  fs.fsyncSync = () => undefined;
  const file = await open(import.meta.filename);
  Object.getPrototypeOf(file).sync = () => Promise.resolve();
  await file.close();
  syncBuiltinESMExports();
}
