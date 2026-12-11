const ignoredBuildContextEntries = new Set([
  '.git',
  'node_modules',
  'dist',
  'npm-debug.log',
]);

export const shouldIgnoreBuildContextEntry = (name: string) =>
  ignoredBuildContextEntries.has(name);
