/**
 * Test files of a worker share the modules it loaded (`isolate: false`), so each is evaluated once. That breaks
 * `vi.mock`: a module that an earlier file loaded is bound to the original, or to that file's mock. This evaluates the
 * modules that import a mocked one again, directly or through others, and leaves the rest alone.
 * `vi.resetModules()` in every file would do too, but costs each file a second.
 */
interface ModuleNode {
  readonly id: string;
  readonly importers: Set<string>;
  promise?: unknown;
  exports?: unknown;
  evaluated: boolean;
}

interface Mocker {
  readonly evaluatedModules: { getModuleById(id: string): ModuleNode | undefined };
  mockPath(originalId: string, id: string, ...rest: unknown[]): void;
}

const worker = globalThis as typeof globalThis & {
  readonly __vitest_mocker__: Mocker;
  rebroidMockedIds?: Set<string>;
};

const evaluateImportersAgain = (mocker: Mocker, mockedId: string) => {
  const seen = new Set([mockedId]);
  for (const id of seen) {
    const node = mocker.evaluatedModules.getModuleById(id);
    if (!node) continue;
    for (const importer of node.importers) seen.add(importer);
    if (id === mockedId) continue;
    node.promise = undefined;
    node.exports = undefined;
    node.evaluated = false;
  }
  for (const id of seen) mocker.evaluatedModules.getModuleById(id)?.importers.clear();
};

if (worker.rebroidMockedIds) {
  // What an earlier file mocked is the original again.
  for (const id of worker.rebroidMockedIds) evaluateImportersAgain(worker.__vitest_mocker__, id);
  worker.rebroidMockedIds.clear();
} else {
  const mocker = worker.__vitest_mocker__;
  const mocked = (worker.rebroidMockedIds = new Set());
  const mockPath = mocker.mockPath.bind(mocker);
  mocker.mockPath = (originalId, id, ...rest) => {
    mocked.add(id);
    evaluateImportersAgain(mocker, id);
    mockPath(originalId, id, ...rest);
  };
}
