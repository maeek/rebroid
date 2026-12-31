import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isOrchestratorErrorCode, statusErrorCode } from './error-codes';

const sourceRoot = join(__dirname, '../..');

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
  });

/** Codes written into HttpException bodies, found from the constructor call. */
const exceptionBodyCodes = (source: string) => {
  const codes: string[] = [];
  const constructor = /new [A-Za-z]*(?:Exception)\(/g;
  for (const match of source.matchAll(constructor)) {
    const body = source.slice(match.index, match.index + 600);
    const end = body.indexOf(');');
    const call = (end === -1 ? body : body.slice(0, end)).replace(
      // Field errors in the details carry their own validation codes.
      /\berrors:\s*\[[^\]]*\]/g,
      '',
    );
    for (const code of call.matchAll(
      /(?:\bcode:\s*|\berrorBody\(\s*)'([a-z0-9_]+)'/g,
    )) {
      codes.push(code[1]);
    }
  }
  return codes;
};

describe('orchestrator error codes', () => {
  it('registers every code that an exception body carries', () => {
    const found = sourceFiles(sourceRoot).flatMap((file) =>
      exceptionBodyCodes(readFileSync(file, 'utf8')).map((code) => ({
        file: relative(sourceRoot, file),
        code,
      })),
    );

    expect(found.map(({ code }) => code)).toEqual(
      expect.arrayContaining(['open_app_quota_exceeded', 'apk_blocked']),
    );
    expect(
      found
        .filter(({ code }) => !isOrchestratorErrorCode(code))
        .map(({ file, code }) => `${file}: ${code}`),
    ).toEqual([]);
  });

  it('derives a registered code from every HTTP error status', () => {
    for (const status of [400, 401, 403, 404, 405, 409, 413, 418, 429]) {
      expect(isOrchestratorErrorCode(statusErrorCode(status))).toBe(true);
    }
    for (const status of [500, 502, 503, 504]) {
      expect(isOrchestratorErrorCode(statusErrorCode(status))).toBe(true);
    }
  });
});
