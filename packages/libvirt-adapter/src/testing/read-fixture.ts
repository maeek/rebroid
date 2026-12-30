import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The text of an XML fixture under `inventory/fixtures`, such as `machines/windows-11-tpm-secure-boot.xml`. */
export const readFixture = (relativePath: string): string =>
  readFileSync(join(__dirname, '../inventory/fixtures', relativePath), 'utf8');

/** The text of a console XML fixture under `console/fixtures`, such as `vnc-socket-live.xml`. */
export const readConsoleFixture = (name: string): string =>
  readFileSync(join(__dirname, '../console/fixtures', name), 'utf8');

/** The text of a domain XML from elsewhere under `import/fixtures`, such as `unraid-gpu.xml`. */
export const readImportFixture = (name: string): string =>
  readFileSync(join(__dirname, '../import/fixtures', name), 'utf8');
