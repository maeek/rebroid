import { execFile } from 'node:child_process';
import { z } from 'zod';
import type { StagedWebSummary } from './restore-stager.port';

const MAX_OUTPUT_BYTES = 1024 * 1024;

class WebRestoreCliError extends Error {
  override name = 'WebRestoreCliError';
}

/**
 * Runs web's restore CLI with plain Node, as web's own code: no inherited
 * environment, so no orchestrator secret reaches it. It prints one JSON
 * object on stdout and a message on stderr when it fails.
 */
export function runWebRestoreCli<T>(
  cliPath: string,
  args: readonly string[],
  schema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    execFile(
      process.execPath,
      ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', cliPath, ...args],
      {
        env: { PATH: process.env.PATH, NODE_ENV: 'production' },
        maxBuffer: MAX_OUTPUT_BYTES,
        signal,
      },
      (error, stdout, stderr) => {
        if (signal?.aborted) {
          reject(signal.reason as Error);
          return;
        }
        if (error) {
          reject(
            new WebRestoreCliError(
              stderr.trim().split('\n')[0] ||
                `The web restore command failed: ${error.message}`,
            ),
          );
          return;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(stdout);
        } catch {
          reject(
            new WebRestoreCliError(
              'The web restore command printed no JSON result.',
            ),
          );
          return;
        }
        const result = schema.safeParse(parsed);
        if (result.success) resolve(result.data);
        else
          reject(
            new WebRestoreCliError(
              `The web restore command printed an unexpected result: ${z.prettifyError(result.error)}`,
            ),
          );
      },
    );
  });
}

export const webSupportedVersionSchema = z.object({
  webSchemaVersion: z.number().int().positive(),
});

export const stagedWebSummarySchema: z.ZodType<StagedWebSummary> = z.object({
  schemaVersionBefore: z.number().int().nonnegative(),
  schemaVersionAfter: z.number().int().positive(),
  apiTokenCount: z.number().int().nonnegative(),
  userCount: z.number().int().nonnegative(),
});
