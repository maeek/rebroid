import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The text of an XML fixture under `inventory/fixtures`, such as `machines/windows-11-tpm-secure-boot.xml`. */
export const readFixture = (relativePath: string): string =>
  readFileSync(join(__dirname, '../inventory/fixtures', relativePath), 'utf8');
