import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { rolldown } from 'rolldown';

const built = new Map<string, Promise<string>>();

/** A source file of the repository bundled into one, in half a second, for a test that runs it as a process or a thread. */
export const builtFrom = (source: string) => {
  const known = built.get(source) ?? build(source);
  built.set(source, known);
  return known;
};

const build = async (source: string) => {
  const bundle = await rolldown({
    input: path.resolve(__dirname, '..', source),
    platform: 'node',
    resolve: { conditionNames: ['@rebroid/source', 'node', 'require', 'default'] },
    external: [/\.node$/, 'cpu-features'],
  });
  const file = path.join(await mkdtemp(path.join(tmpdir(), 'rebroid-built-')), 'index.cjs');
  await bundle.write({ file, format: 'cjs', codeSplitting: false });
  return file;
};
