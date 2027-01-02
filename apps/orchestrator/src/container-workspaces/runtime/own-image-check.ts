import { selkiesClientVersion } from '../catalog/workspace-images';
import { workspaceImageUnsupported } from '../lifecycle/workspace-errors';

/** Refuses an image with another Selkies than the console's client, whose screen would stay black. One that does not say may well work. */
export const assertSupportedSelkies = (version: string | null) => {
  if (version !== null && version !== selkiesClientVersion)
    throw workspaceImageUnsupported(version, selkiesClientVersion);
};
