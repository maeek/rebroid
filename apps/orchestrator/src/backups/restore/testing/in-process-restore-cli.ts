import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

/**
 * `execFile` for web's bundled restore CLI: runs the command in this process
 * with its own arguments and output, because starting Node for each restore
 * takes most of a test. `backup-format-samples.spec.ts` starts the process.
 */
export const execFileInProcess = (
  _node: string,
  [, cliPath, ...args]: string[],
  _options: object,
  done: (error: Error | null, stdout: string, stderr: string) => void,
) => {
  let stdout = '';
  let stderr = '';
  const cli = {
    argv: ['node', cliPath, ...args],
    exitCode: 0,
    stdout: { write: (text: string) => (stdout += text) },
    stderr: { write: (text: string) => (stderr += text) },
  };
  new Function('require', 'process', readFileSync(cliPath, 'utf8'))(
    createRequire(cliPath),
    cli,
  );
  done(cli.exitCode ? new Error('Command failed') : null, stdout, stderr);
};
