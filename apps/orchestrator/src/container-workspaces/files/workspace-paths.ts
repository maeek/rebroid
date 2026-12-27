import { workspaceDownloadsFolder } from '@rebroid/core/contracts/container-workspace-values';
import type { WorkspaceRun } from '../streams/workspace-stream-session';
import type { LiveWorkspace } from '../streams/workspace-stream-targets';

/** For the open stream of a workspace, and for a workspace without one. */
export const maxUploadsAtOnce = 4;

const isIn = (folder: string, path: string) =>
  path === folder || path.startsWith(`${folder}/`);

/**
 * Whether Selkies could read a part of the path as a way up. It resolves `..`
 * by itself, and takes a backslash at either end of a path for a slash.
 */
const leadsUp = (path: string) =>
  path.split('/').some((part) => /^\\*\.\.?\\*$/.test(part));

/**
 * The topmost folder that a caller may open, below the home folder. The owner
 * has the whole home folder on the desktop already. An administrator who
 * controls somebody else's screen gets no copy of it by that, and nobody finds
 * more here than a desktop that was locked down shows.
 */
export const topFolderOf = (
  userId: string,
  {
    run: { offers, servesHome },
    ownerUserId,
    isLockedDown,
  }: Pick<LiveWorkspace, 'isLockedDown' | 'ownerUserId' | 'run'>,
) =>
  servesHome && offers.downloads && !isLockedDown && userId === ownerUserId
    ? ''
    : workspaceDownloadsFolder;

/**
 * What Selkies calls a path below the home folder, or null for one outside
 * `top` or outside what this run serves.
 */
export const servedPathOf = (
  path: string,
  top: string,
  { servesHome }: Pick<WorkspaceRun, 'servesHome'>,
) => {
  if (leadsUp(path) || (top !== '' && !isIn(top, path))) return null;
  if (servesHome) return path;
  if (!isIn(workspaceDownloadsFolder, path)) return null;
  return path.slice(workspaceDownloadsFolder.length + 1);
};

/** As the header of an upload carries a path. */
export const encodedPath = (path: string) =>
  path.split('/').map(encodeURIComponent).join('/');

/**
 * Where Selkies puts a file that the page of the screen sends to Downloads,
 * percent-encoded like `path`. Null for one that is no path below it.
 */
export const downloadsPathOf = (path: string, servesHome: boolean) => {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  if (leadsUp(decoded)) return null;
  return servesHome ? `${workspaceDownloadsFolder}/${path}` : path;
};
